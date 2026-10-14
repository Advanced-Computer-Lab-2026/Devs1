const { test, expect } = require('@playwright/test');
const path = require('path');

require('../server/node_modules/dotenv').config({ path: path.join(__dirname, '../server/.env') });
const mongoose = require('../server/node_modules/mongoose');
const bcrypt = require('../server/node_modules/bcryptjs');
const jwt = require('../server/node_modules/jsonwebtoken');
const connectDB = require('../server/src/config/database');
const User = require('../server/src/models/User');
const Student = require('../server/src/models/Student');
const Schedule = require('../server/src/models/Schedule');
const Course = require('../server/src/models/Course');
const AcademicTerm = require('../server/src/models/AcademicTerm');
const StandardScheduleTemplate = require('../server/src/models/StandardScheduleTemplate');
const WholeScheduleSwapRequest = require('../server/src/models/WholeScheduleSwapRequest');
const { getCurrentActiveAcademicTerm } = require('../server/src/services/academicTermService');

const TEST_PASSWORD = 'Test1234!';
let term;
let originalSwapDeadline;
let fixtures = [];
let createdRequestIds = [];
let fixtureSet;
let sourceGroup;
let destinationGroup;
let testCourseCode;

const sortedCourseCodes = async (template) => {
  const courses = await Course.find({ _id: template.courses.map((entry) => entry.course) }).select('code').lean();
  return courses.map((course) => course.code.trim().toUpperCase()).sort();
};

const fixtureUser = async (template, studentType = 'NORMAL') => {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const user = await User.create({
    username: `swap-${suffix}`,
    fullName: `Swap Fixture ${suffix}`,
    email: `swap.fixture.${suffix}@student.guc.edu.eg`,
    passwordHash: await bcrypt.hash(TEST_PASSWORD, 10),
    role: 'STUDENT',
    accountStatus: 'ACTIVE',
  });
  const student = await Student.create({
    user: user._id,
    studentId: `${80 + (fixtures.length % 10)}-${String(Math.floor(Math.random() * 100000)).padStart(5, '0')}`,
    studentType,
    major: template?.major || 'CS',
    currentSemester: template?.semester || 5,
    gpa: 2.5,
    academicStanding: 'GOOD_ACADEMIC_STANDING',
    enrollmentStatus: 'ACTIVE',
    walletBalance: 0,
    ...(template ? { studyGroup: template.studyGroup } : {}),
  });
  const fixture = { user, student, template };
  fixtures.push(fixture);

  if (template) {
    await Schedule.create({
      student: student._id,
      academicTerm: term._id,
      scheduleType: 'STANDARD',
      status: 'PROCESSED',
      standardScheduleTemplate: template._id,
      entries: template.courses.map((entry) => ({
        course: entry.course,
        courseOffering: entry.courseOffering,
        lectureGroupNumber: entry.lectureGroupNumber,
        tutorialGroupNumber: entry.tutorialGroupNumber,
        labGroupNumber: entry.labGroupNumber,
        creditHours: entry.creditHours,
        isMandatory: true,
        addedThroughExtraHours: false,
      })),
      registeredCreditHours: template.registeredCreditHours,
      processedAt: new Date(),
    });
  }
  return fixture;
};

const tokenFor = (fixture) => jwt.sign(
  { id: String(fixture.user._id), role: 'STUDENT' },
  process.env.JWT_SECRET,
  { expiresIn: '15m' }
);

const api = async (fixture, route, method = 'GET', body) => fetch(`http://localhost:5000/api/schedules${route}`, {
  method,
  headers: {
    Authorization: `Bearer ${tokenFor(fixture)}`,
    ...(body ? { 'Content-Type': 'application/json' } : {}),
  },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

const loginAs = async (page, fixture) => {
  await page.goto('/login');
  await page.evaluate(() => {
    localStorage.removeItem('gucToken');
    localStorage.removeItem('gucUser');
  });
  await page.reload();
  await page.getByLabel('Email').fill(fixture.user.email);
  await page.getByLabel('Password').fill(TEST_PASSWORD);
  const loginResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/auth/login') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: /log in/i }).click();
  expect((await loginResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/home$/);
};

test.describe('Whole-schedule swap lifecycle', () => {
  test.beforeAll(async () => {
    await connectDB();
    term = await getCurrentActiveAcademicTerm();
    if (!term) throw new Error('No current or upcoming academic term is available for swap integration tests.');
    originalSwapDeadline = term.wholeScheduleSwapDeadline;
    const templates = await StandardScheduleTemplate.find({
      academicTerm: term._id,
      publicationStatus: 'PUBLISHED',
    }).sort({ major: 1, semester: 1, groupNumber: 1 }).lean();
    const withCodes = await Promise.all(templates.map(async (template) => ({
      template,
      codes: await sortedCourseCodes(template),
    })));

    let matchingPair;
    let differentCourseTemplate;
    for (const source of withCodes) {
      for (const destination of withCodes) {
        if (
          source.template.major === destination.template.major &&
          source.template.semester === destination.template.semester &&
          Number(source.template.groupNumber) !== Number(destination.template.groupNumber) &&
          JSON.stringify(source.codes) === JSON.stringify(destination.codes)
        ) {
          matchingPair = { source: source.template, destination: destination.template, codes: source.codes };
          differentCourseTemplate = withCodes.find((candidate) =>
            candidate.template.major === destination.template.major &&
            candidate.template.semester === destination.template.semester &&
            Number(candidate.template.groupNumber) === Number(destination.template.groupNumber) &&
            JSON.stringify(candidate.codes) !== JSON.stringify(source.codes)
          )?.template;
          if (differentCourseTemplate) break;
        }
      }
      if (matchingPair && differentCourseTemplate) break;
    }
    if (!matchingPair || !differentCourseTemplate) {
      throw new Error('Integration fixtures require published same-course templates in two groups plus a same-group template with a different course set.');
    }
    testCourseCode = matchingPair.codes[0];

    const [requester, recipient, concurrentRecipient, otherGroupOne, mismatched, advising] = await Promise.all([
      fixtureUser(matchingPair.source),
      fixtureUser(matchingPair.destination),
      fixtureUser(matchingPair.destination),
      fixtureUser(matchingPair.source),
      fixtureUser(differentCourseTemplate),
      fixtureUser(null, 'ADVISING'),
    ]);
    fixtureSet = { requester, recipient, concurrentRecipient, otherGroupOne, mismatched, advising };
    sourceGroup = Number(matchingPair.source.groupNumber);
    destinationGroup = Number(matchingPair.destination.groupNumber);
  });

  test.afterAll(async () => {
    if (term && originalSwapDeadline) {
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { wholeScheduleSwapDeadline: originalSwapDeadline } });
    }
    const studentIds = fixtures.map((fixture) => fixture.student._id);
    const userIds = fixtures.map((fixture) => fixture.user._id);
    if (studentIds.length) {
      await WholeScheduleSwapRequest.deleteMany({
        $or: [
          { requester: { $in: studentIds } },
          { completedByStudent: { $in: studentIds } },
        ],
      });
      await Schedule.deleteMany({ student: { $in: studentIds } });
      await Student.deleteMany({ _id: { $in: studentIds } });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    await mongoose.disconnect();
  });

  test('submits, filters anonymously, completes atomically, records history, withdraws, and expires requests', async ({ page }) => {
    test.setTimeout(60_000);
    const { requester, recipient, concurrentRecipient, otherGroupOne, mismatched, advising } = fixtureSet;
    const groupOne = sourceGroup;
    const groupTwo = destinationGroup;

    const courseRecords = await Course.find({ _id: requester.template.courses.map((entry) => entry.course) }).select('code name').lean();
    const courseById = new Map(courseRecords.map((course) => [String(course._id), course]));
    const invalidMongooseRequest = new WholeScheduleSwapRequest({
      requester: requester.student._id,
      academicTerm: term._id,
      currentTemplate: requester.template._id,
      currentGroupNumber: groupOne,
      desiredGroupNumbers: [groupTwo, groupTwo],
      currentScheduleSnapshot: requester.template.courses.map((entry) => ({
        ...entry,
        courseCode: courseById.get(String(entry.course)).code,
        courseName: courseById.get(String(entry.course)).name,
      })),
    });
    await expect(invalidMongooseRequest.validate()).rejects.toThrow(/unique/i);

    const invalidBody = await api(requester, '/me/swap-requests', 'POST', { desiredGroupNumbers: [] });
    expect(invalidBody.status).toBe(400);
    const unknownGroup = await api(requester, '/me/swap-requests', 'POST', { desiredGroupNumbers: [999] });
    expect(unknownGroup.status).toBe(400);
    const advisingRead = await api(advising, '/me/swap-requests/open');
    expect(advisingRead.status).toBe(403);
    const advisingCreate = await api(advising, '/me/swap-requests', 'POST', { desiredGroupNumbers: [groupTwo] });
    expect(advisingCreate.status).toBe(403);

    await loginAs(page, requester);
    await page.goto('/schedule/swap-groups');
    await expect(page.getByText('Complete current schedule (used for the request)')).toBeVisible();
    await expect(page.getByText(/Lecture group \d+/).first()).toBeVisible();
    await expect(page.getByText(/Tutorial group \d+/).first()).toBeVisible();
    await page.getByLabel(`Group ${groupTwo}`).check();
    const submitResponsePromise = page.waitForResponse((response) =>
      response.url().endsWith('/api/schedules/me/swap-requests') && response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Submit swap request' }).click();
    const submitResponse = await submitResponsePromise;
    expect(submitResponse.status()).toBe(201);
    const submitted = await submitResponse.json();
    createdRequestIds.push(submitted.requestId);
    await expect(page.getByText(/already have an open request/i)).toBeVisible();

    const duplicateSubmit = await api(requester, '/me/swap-requests', 'POST', { desiredGroupNumbers: [groupTwo] });
    expect(duplicateSubmit.status).toBe(409);
    const selfComplete = await api(requester, `/me/swap-requests/${submitted.requestId}/complete`, 'POST');
    expect(selfComplete.status).toBe(400);

    const mismatchedOpen = await api(mismatched, '/me/swap-requests/open');
    expect(mismatchedOpen.status).toBe(200);
    expect((await mismatchedOpen.json()).requests).toHaveLength(0);
    const mismatchedComplete = await api(mismatched, `/me/swap-requests/${submitted.requestId}/complete`, 'POST');
    expect(mismatchedComplete.status).toBe(409);
    expect((await WholeScheduleSwapRequest.findById(submitted.requestId).lean()).status).toBe('OPEN');

    await Schedule.updateOne(
      { student: recipient.student._id, academicTerm: term._id },
      { $set: { status: 'DRAFT' } },
      { runValidators: true }
    );
    const unprocessedOpen = await api(recipient, '/me/swap-requests/open');
    expect((await unprocessedOpen.json()).requests).toHaveLength(0);
    const unprocessedComplete = await api(recipient, `/me/swap-requests/${submitted.requestId}/complete`, 'POST');
    expect(unprocessedComplete.status).toBe(409);
    await Schedule.updateOne(
      { student: recipient.student._id, academicTerm: term._id },
      { $set: { status: 'PROCESSED' } },
      { runValidators: true }
    );

    await loginAs(page, recipient);
    await page.goto('/schedule/swap-requests');
    const eligiblePanel = page.locator('.admin-panel').filter({ hasText: 'Open requests you can complete' }).first();
    await expect(eligiblePanel.getByText(`Current group ${groupOne}`)).toBeVisible();
    await expect(eligiblePanel.getByText(/desired groups/i)).toBeVisible();
    await expect(eligiblePanel).not.toContainText(requester.user.fullName);
    await expect(eligiblePanel).not.toContainText(requester.user.email);
    await expect(eligiblePanel.getByText(testCourseCode).first()).toBeVisible();
    await eligiblePanel.getByRole('button', { name: new RegExp(`Complete swap into group ${groupOne}`) }).click();
    await expect(page.getByRole('status').filter({ hasText: /swap completed/i })).toBeVisible();
    const recipientCompletedCard = page.locator('.swap-request-history').filter({ hasText: `Group ${groupOne}` }).first();
    await expect(recipientCompletedCard.getByText('You completed this request.')).toBeVisible();
    await expect(recipientCompletedCard.getByText(`Your group after completion: ${groupOne}`)).toBeVisible();

    const requesterSchedule = await Schedule.findOne({ student: requester.student._id, academicTerm: term._id }).lean();
    const recipientSchedule = await Schedule.findOne({ student: recipient.student._id, academicTerm: term._id }).lean();
    expect(String(requesterSchedule.standardScheduleTemplate)).toBe(String(recipient.template._id));
    expect(String(recipientSchedule.standardScheduleTemplate)).toBe(String(requester.template._id));
    const assignmentSignature = (entries) => entries.map((entry) => ({
      course: String(entry.course),
      courseOffering: String(entry.courseOffering),
      lectureGroupNumber: entry.lectureGroupNumber ?? null,
      tutorialGroupNumber: entry.tutorialGroupNumber ?? null,
      labGroupNumber: entry.labGroupNumber ?? null,
      creditHours: Number(entry.creditHours),
    })).sort((a, b) => a.course.localeCompare(b.course));
    expect(assignmentSignature(requesterSchedule.entries)).toEqual(assignmentSignature(recipient.template.courses));
    expect(assignmentSignature(recipientSchedule.entries)).toEqual(assignmentSignature(requester.template.courses));
    expect((await Student.findById(requester.student._id).lean()).studyGroup).toBe(recipient.template.studyGroup);
    expect((await Student.findById(recipient.student._id).lean()).studyGroup).toBe(requester.template.studyGroup);
    expect((await WholeScheduleSwapRequest.findById(submitted.requestId).lean()).status).toBe('COMPLETED');

    const concurrentRequestResponse = await api(concurrentRecipient, '/me/swap-requests', 'POST', { desiredGroupNumbers: [groupOne] });
    expect(concurrentRequestResponse.status).toBe(201);
    const concurrentRequest = await concurrentRequestResponse.json();
    createdRequestIds.push(concurrentRequest.requestId);
    const competingCompletions = await Promise.all([
      api(recipient, `/me/swap-requests/${concurrentRequest.requestId}/complete`, 'POST'),
      api(otherGroupOne, `/me/swap-requests/${concurrentRequest.requestId}/complete`, 'POST'),
    ]);
    expect(competingCompletions.map((response) => response.status).sort()).toEqual([200, 409]);
    expect((await WholeScheduleSwapRequest.findById(concurrentRequest.requestId).lean()).status).toBe('COMPLETED');

    await loginAs(page, requester);
    await page.goto('/schedule/swap-requests');
    const completedHistory = page.locator('.swap-request-history').filter({ hasText: `Group ${groupOne}` }).first();
    await expect(completedHistory.getByText('COMPLETED')).toBeVisible();
    await expect(completedHistory.getByText(`Your group after completion: ${groupTwo}`)).toBeVisible();

    await page.goto('/schedule/swap-groups');
    await page.getByLabel(`Group ${groupOne}`).check();
    const secondSubmitPromise = page.waitForResponse((response) =>
      response.url().endsWith('/api/schedules/me/swap-requests') && response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Submit swap request' }).click();
    const secondSubmit = await secondSubmitPromise;
    expect(secondSubmit.status()).toBe(201);
    const withdrawableRequest = await secondSubmit.json();
    createdRequestIds.push(withdrawableRequest.requestId);

    await page.goto('/schedule/swap-requests');
    const withdrawButton = page.getByRole('button', { name: 'Withdraw request' }).first();
    await expect(withdrawButton).toBeVisible();
    await withdrawButton.click();
    await expect(page.getByRole('status').filter({ hasText: /request was withdrawn/i })).toBeVisible();
    await expect(page.locator('.swap-request-history').filter({ hasText: 'WITHDRAWN' }).first()).toBeVisible();

    const expiringSubmit = await api(requester, '/me/swap-requests', 'POST', { desiredGroupNumbers: [groupOne] });
    expect(expiringSubmit.status).toBe(201);
    const expiringRequest = await expiringSubmit.json();
    createdRequestIds.push(expiringRequest.requestId);
    await AcademicTerm.updateOne({ _id: term._id }, { $set: { wholeScheduleSwapDeadline: new Date(Date.now() - 1000) } });
    try {
      const lateCompletion = await api(recipient, `/me/swap-requests/${expiringRequest.requestId}/complete`, 'POST');
      expect(lateCompletion.status).toBe(403);
      expect((await WholeScheduleSwapRequest.findById(expiringRequest.requestId).lean()).status).toBe('EXPIRED');
    } finally {
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { wholeScheduleSwapDeadline: originalSwapDeadline } });
    }

    const ownHistoryResponse = await api(requester, '/me/swap-requests');
    expect(ownHistoryResponse.status).toBe(200);
    const history = await ownHistoryResponse.json();
    expect(history.requests.map((request) => request.status)).toEqual(expect.arrayContaining(['COMPLETED', 'WITHDRAWN', 'EXPIRED']));

    await loginAs(page, advising);
    await page.goto('/schedule/swap-groups');
    await expect(page.getByText(/only normal students/i)).toBeVisible();
    await page.goto('/schedule/swap-requests');
    await expect(page.getByText(/only normal students/i)).toBeVisible();
  });
});
