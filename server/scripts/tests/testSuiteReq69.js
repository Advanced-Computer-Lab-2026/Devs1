#!/usr/bin/env node
// Requirement 69: node scripts/tests/testSuiteReq69.js [--ui] [--integration].
// --integration uses and removes a unique test database, never the configured database.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const mountApiRoutes = require("../../src/routes");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const { validateRemovalDecisionBody } = require("../../src/validators/coordinatorValidator");
const { installControlledModels } = require("./req69TestDatabase");

const id = () => new mongoose.Types.ObjectId();
const snapshot = (value) => JSON.parse(JSON.stringify(value));
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  const integration = process.argv.includes("--integration");
  const databaseName = `devs1_req69_test_${randomUUID().replaceAll("-", "")}`;
  let restore;
  let server;
  const originalSecret = process.env.JWT_SECRET;
  try {
    if (integration) {
      const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
      assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
      await mongoose.connect(uri, { dbName: databaseName, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
      assert.equal(mongoose.connection.name, databaseName);
      await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
      console.log(`Isolated MongoDB database: ${databaseName}`);
    } else {
      restore = installControlledModels();
      console.log("Using controlled model responses. Real MongoDB transactions require --integration.");
    }
    const save = async (Model, data) => {
      const document = new Model(data);
      await document.save();
      return document;
    };
    let nextUser = 0;
    const userFixture = (role, input = {}) => {
      nextUser += 1;
      return save(User, {
        username: `sample-user-${nextUser}`,
        fullName: `Sample User ${nextUser}`,
        email: `sample.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture",
        role,
        ...input,
      });
    };
    const coordinator = await userFixture("COORDINATOR");
    const otherCoordinator = await userFixture("COORDINATOR");
    const administrator = await userFixture("ADMINISTRATOR");
    const advisorUser = await userFixture("ADVISOR");
    const advisor = await save(Advisor, { user: advisorUser._id });
    const inactiveCoordinator = await userFixture("COORDINATOR", { accountStatus: "INACTIVE" });
    const makeTerm = (academicYear, offset = 0) => {
      const now = Date.now() + offset * 86400000;
      const day = 86400000;
      return save(AcademicTerm, {
        academicYear, season: "WINTER",
        termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 150 * day),
        teachingStartDate: new Date(now), teachingEndDate: new Date(now + 100 * day),
        registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
        advisingDeadline: new Date(now + 20 * day), wholeScheduleSwapDeadline: new Date(now + 20 * day),
      });
    };
    const currentTerm = await makeTerm("2026/2027");
    const previousTerm = await makeTerm("2025/2026", -370);
    const nextTerm = await makeTerm("2027/2028", 370);
    const removedCourse = await save(Course, {
      code: "TEST 101", name: "Foundations of Computing", courseType: "CORE", majors: ["CS"],
      creditHours: 2, lectureHours: 2, recommendedSemester: 5, offeringSeasons: ["WINTER"],
    });
    const keptCourse = await save(Course, {
      code: "TEST 102", name: "Programming Methods", courseType: "CORE", majors: ["CS"],
      creditHours: 2, lectureHours: 2, recommendedSemester: 5, offeringSeasons: ["WINTER"],
    });
    const offerings = new Map();
    for (const term of [currentTerm, previousTerm, nextTerm]) {
      for (const [index, course] of [removedCourse, keptCourse].entries()) {
        const offering = await save(CourseOffering, {
          academicTerm: term._id, course: course._id, publicationStatus: "PUBLISHED",
          instructors: [{ fullName: "Dr. Sample Instructor", email: "instructor@guc.edu.eg", role: "DOCTOR" }],
          eligibleGroups: [{ major: "CS", semester: 5, studyGroup: "1" }],
          groups: [{ type: "LECTURE", major: "CS", groupNumber: 1, day: index ? "MONDAY" : "SUNDAY",
            startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, assignedStudentCount: 0 }],
        });
        offerings.set(`${term._id}:${course._id}`, offering);
      }
    }
    let nextStudent = 69000;
    const scheduleFixture = (student, term = currentTerm, input = {}) => save(Schedule, {
      student: student._id, academicTerm: term._id, scheduleType: "ADVISING", status: "DRAFT", version: 2,
      entries: [removedCourse, keptCourse].map((course) => ({
        course: course._id, courseOffering: offerings.get(`${term._id}:${course._id}`)._id,
        creditHours: course.creditHours, lectureGroupNumber: 1, isMandatory: true,
      })),
      registeredCreditHours: 4,
      ...input,
    });
    const scenario = async ({ schedule = true, request = {} } = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT");
      const student = await save(Student, {
        user: user._id, studentId: `90-${nextStudent}`, studentType: "ADVISING", major: "CS",
        currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING",
      });
      await save(AcademicRecord, {
        student: student._id, course: removedCourse._id, academicTerm: previousTerm._id,
        status: "FAILED", grade: "F", creditHours: removedCourse.creditHours,
      });
      const removal = await save(MandatoryCourseRemovalRequest, {
        student: student._id, advisor: advisor._id, course: removedCourse._id,
        reasonType: "MAKEUP_ELIGIBILITY", reason: "First makeup eligibility needs review.", ...request,
      });
      const draft = schedule ? await scheduleFixture(student) : null;
      return { user, student, removal, draft };
    };
    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(require("cors")());
    app.use(express.json());
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, user, body) => {
      const response = await fetch(`${baseUrl}${url}`, {
        method: body === undefined ? "GET" : "PATCH",
        headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${token(user)}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, data: await response.json() };
    };
    const decide = (removal, body = { status: "APPROVED", responseNote: "Eligibility confirmed." }, actor = coordinator) =>
      request(`/api/coordinator/mandatory-course-removal-requests/${removal._id}/decision`, actor, body);
    const readDraft = (draft) => Schedule.findById(draft._id).lean();
    const details = (fixture) => request(`/api/advising-students/${fixture.student.studentId}`, coordinator);
    const countProcessedSeat = async (term) => {
      for (const course of [removedCourse, keptCourse]) {
        const offering = await CourseOffering.findById(offerings.get(`${term._id}:${course._id}`)._id);
        for (const group of offering.groups) group.assignedStudentCount += 1;
        await offering.save();
      }
    };

    await check("Joi and Mongoose require a decision note and server-owned audit fields", async () => {
      for (const body of [{}, { status: "PENDING", responseNote: "Note" }, { status: "APPROVED", responseNote: " " },
        { status: "APPROVED", responseNote: null }, { status: "REJECTED", responseNote: "x".repeat(2001) }]) {
        let code;
        validateRemovalDecisionBody({ body }, { status(value) { code = value; return this; }, json() {} }, () => {});
        assert.equal(code, 400);
      }
      const pending = {
        student: id(), course: id(), advisor: id(),
        reasonType: "MAKEUP_ELIGIBILITY", reason: "First makeup eligibility needs review.",
      };
      for (const status of ["APPROVED", "REJECTED"]) {
        await assert.rejects(new MandatoryCourseRemovalRequest({ ...pending, status }).validate(),
          (error) => Boolean(error.errors.responseNote && error.errors.decidedBy && error.errors.decidedAt));
      }
      await new MandatoryCourseRemovalRequest(pending).validate();
      await new MandatoryCourseRemovalRequest({
        ...pending, status: "APPROVED", responseNote: "Confirmed.", decidedAt: new Date(), decidedBy: coordinator._id,
      }).validate();
      await assert.rejects(new MandatoryCourseRemovalRequest({
        ...pending, status: "APPROVED", responseNote: "x".repeat(2001), decidedAt: new Date(), decidedBy: coordinator._id,
      }).validate(), (error) => Boolean(error.errors.responseNote));
      // Legacy decisions remain readable and valid when their status is unchanged.
      await MandatoryCourseRemovalRequest.hydrate({ ...pending, _id: id(), status: "APPROVED" }).validate();
    });
    await check("only an active persisted Coordinator may decide a request", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [advisorUser, 403], [administrator, 403],
        [inactiveCoordinator, 403], [{ _id: administrator._id, role: "COORDINATOR" }, 403]]) {
        assert.equal((await decide(fixture.removal, undefined, actor)).status, status);
      }
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
    });
    await check("route validation rejects malformed IDs, missing notes and mass assignment", async () => {
      const fixture = await scenario();
      assert.equal((await decide({ _id: "invalid" })).status, 400);
      for (const body of [{}, { status: "APPROVED", responseNote: " " },
        { status: "APPROVED", responseNote: "Valid", student: String(id()) },
        { status: "APPROVED", responseNote: "Valid", decidedBy: String(id()) }]) {
        assert.equal((await decide(fixture.removal, body)).status, 400);
      }
      assert.equal((await decide({ _id: id() })).status, 404);
    });
    await check("invalid student, course and Advisor references reject the decision", async () => {
      for (const field of ["student", "course", "advisor"]) {
        const fixture = await scenario({ request: { [field]: id() } });
        assert.equal((await decide(fixture.removal)).status, 409);
        assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
      }
    });
    await check("rejection stores the note and audit fields while preserving mandatory courses and drafts", async () => {
      const fixture = await scenario();
      const before = snapshot(await readDraft(fixture.draft));
      const response = await decide(fixture.removal, { status: "REJECTED", responseNote: "  The course must be repeated.  " });
      assert.equal(response.status, 200);
      assert.equal(response.data.decision.updatedSchedules, 0);
      const saved = await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean();
      assert.equal(saved.status, "REJECTED");
      assert.equal(saved.responseNote, "The course must be repeated.");
      assert.equal(String(saved.decidedBy), String(coordinator._id));
      assert.ok(saved.decidedAt);
      assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
      assert.equal((await details(fixture)).data.mandatoryCourses.candidates[0].courseId, String(removedCourse._id));
      assert.equal((await decide(fixture.removal)).status, 409);
    });
    await check("approval removes the course from all unprocessed drafts and recalculates hours", async () => {
      const fixture = await scenario();
      const review = await scheduleFixture(fixture.student, nextTerm, { status: "READY_FOR_STUDENT_REVIEW", readyForStudentReviewAt: new Date() });
      const processed = await scheduleFixture(fixture.student, previousTerm, { status: "PROCESSED", processedAt: new Date() });
      await countProcessedSeat(previousTerm);
      const unrelated = await scenario();
      const processedBefore = snapshot(await readDraft(processed));
      const unrelatedBefore = snapshot(await readDraft(unrelated.draft));
      const offeringBefore = snapshot(await CourseOffering.find().lean());
      const response = await decide(fixture.removal);
      assert.equal(response.status, 200);
      assert.equal(response.data.decision.updatedSchedules, 2);
      for (const draft of [fixture.draft, review]) {
        const saved = await readDraft(draft);
        assert.deepEqual(saved.entries.map((entry) => String(entry.course)), [String(keptCourse._id)]);
        assert.equal(saved.registeredCreditHours, 2);
        assert.equal(saved.version, 3);
        assert.equal(saved.status, "DRAFT");
        assert.equal(saved.readyForStudentReviewAt, undefined);
        assert.equal(String(saved.lastUpdatedBy), String(coordinator._id));
      }
      assert.deepEqual(snapshot(await readDraft(processed)), processedBefore);
      assert.deepEqual(snapshot(await readDraft(unrelated.draft)), unrelatedBefore);
      assert.deepEqual(snapshot(await CourseOffering.find().lean()), offeringBefore);
      const refreshed = (await details(fixture)).data;
      assert.equal(refreshed.mandatoryCourses.candidates.length, 0);
      assert.equal(refreshed.mandatoryCourses.removedByApproval[0].courseId, String(removedCourse._id));
      assert.equal(refreshed.student.pendingRequests.length, 0);
      assert.equal((await decide(fixture.removal)).status, 409);
    });
    await check("approval works before a draft exists and supports removing the last course", async () => {
      const withoutDraft = await scenario({ schedule: false });
      assert.equal((await decide(withoutDraft.removal)).data.decision.updatedSchedules, 0);
      const fixture = await scenario();
      const draft = await Schedule.findById(fixture.draft._id);
      draft.entries = draft.entries.filter((entry) => String(entry.course) === String(removedCourse._id));
      draft.registeredCreditHours = 2;
      await draft.save();
      assert.equal((await decide(fixture.removal)).status, 200);
      const saved = await readDraft(fixture.draft);
      assert.equal(saved.registeredCreditHours, 0);
      assert.deepEqual(saved.entries, []);
    });
    await check("concurrent decisions allow one result and preserve its audit record", async () => {
      const fixture = await scenario();
      const responses = await Promise.all([
        decide(fixture.removal),
        decide(fixture.removal, { status: "REJECTED", responseNote: "Alternative decision." }, otherCoordinator),
      ]);
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
      const winner = responses.find((response) => response.status === 200).data.decision;
      const saved = await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean();
      assert.equal(saved.status, winner.status);
      assert.equal(saved.responseNote, winner.responseNote);
    });
    await check("failed request persistence rolls back draft changes and permits a safe retry", async () => {
      const fixture = await scenario();
      const before = snapshot(await readDraft(fixture.draft));
      const originalSave = MandatoryCourseRemovalRequest.prototype.save;
      const originalError = console.error;
      try {
        MandatoryCourseRemovalRequest.prototype.save = async function (options) {
          if (String(this._id) === String(fixture.removal._id)) throw new Error("Simulated decision persistence failure");
          return originalSave.call(this, options);
        };
        console.error = () => {};
        const response = await decide(fixture.removal);
        assert.equal(response.status, 500);
        assert.equal(response.data.message, "Unable to save the removal decision.");
      } finally {
        MandatoryCourseRemovalRequest.prototype.save = originalSave;
        console.error = originalError;
      }
      assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
      assert.equal((await decide(fixture.removal)).status, 200);
    });
    await check("standard schedules are preserved and changed review-ready drafts are hidden from students", async () => {
      const fixture = await scenario();
      const draft = await Schedule.findById(fixture.draft._id);
      draft.status = "READY_FOR_STUDENT_REVIEW";
      draft.readyForStudentReviewAt = new Date();
      await draft.save();
      const normalUser = await userFixture("STUDENT");
      nextStudent += 1;
      const normalStudent = await save(Student, {
        user: normalUser._id, studentId: `90-${nextStudent}`, studentType: "NORMAL", major: "CS",
        currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", studyGroup: "1",
      });
      const template = await save(StandardScheduleTemplate, {
        academicTerm: currentTerm._id, major: "CS", semester: 5, studyGroup: "1", groupNumber: 1,
        courses: draft.entries, registeredCreditHours: 4, publicationStatus: "PUBLISHED",
      });
      const standard = await scheduleFixture(normalStudent, currentTerm, {
        scheduleType: "STANDARD", status: "PROCESSED", standardScheduleTemplate: template._id,
      });
      await countProcessedSeat(currentTerm);
      const before = snapshot(await readDraft(standard));
      assert.equal((await decide(fixture.removal)).status, 200);
      assert.equal((await request("/api/schedules/me/current", fixture.user)).status, 403);
      assert.deepEqual(snapshot(await readDraft(standard)), before);
    });
    await check("a failure in a later draft rolls back earlier draft changes and the decision", async () => {
      const fixture = await scenario();
      const second = await scheduleFixture(fixture.student, nextTerm);
      const before = snapshot(await Schedule.find({ student: fixture.student._id }).sort({ _id: 1 }).lean());
      const originalSave = Schedule.prototype.save;
      const originalError = console.error;
      try {
        Schedule.prototype.save = async function (options) {
          if (String(this._id) === String(second._id)) throw new Error("Simulated draft persistence failure");
          return originalSave.call(this, options);
        };
        console.error = () => {};
        assert.equal((await decide(fixture.removal)).status, 500);
      } finally {
        Schedule.prototype.save = originalSave;
        console.error = originalError;
      }
      assert.deepEqual(snapshot(await Schedule.find({ student: fixture.student._id }).sort({ _id: 1 }).lean()), before);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
    });

    if (process.argv.includes("--ui")) {
      const { runRemovalDecisionUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteMandatoryCourseRemoval.mjs")));
      await runRemovalDecisionUi({ baseUrl, coordinator, advisorUser, scenario, token, check });
    }
    console.log(`${passed} requirement-69 checks passed (${integration ? "isolated MongoDB" : "controlled models"}).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (restore) restore();
    if (integration && mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName && /^devs1_req69_test_[a-f0-9]{32}$/.test(databaseName)) {
      await mongoose.connection.dropDatabase();
      console.log(`Removed isolated test database: ${databaseName}`);
    }
    await mongoose.disconnect();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
