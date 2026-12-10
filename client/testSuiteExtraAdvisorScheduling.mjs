import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";

const term = { id: "term1", _id: "term1", season: "WINTER", academicYear: "2026/2027" };
const studentId = "61-00001";
const apiPath = `/api/advising-students/${studentId}`;
const detailsPath = `/advising/students/${studentId}/draft-schedule`;
const course = (id, name, hours = 4) => ({
  courseId: `course-${id}`, courseOfferingId: `offering-${id}`, code: `CSEN ${id}`, name,
  courseType: "CORE", semester: 5, creditHours: hours, lectureHours: 2, tutorialHours: 0, labHours: 0,
});
const existing = course(500, "Existing course");
const candidate = course(501, "Algorithms");
const full = course(502, "Full course", 1);
const overLimit = course(503, "Over-limit course", 6);
const databases = course(504, "Databases", 3);
const networks = course(505, "Networks", 2);
const group = (groupNumber, day, remainingCapacity = 5) => ({
  id: `lecture-${groupNumber}`, type: "LECTURE", groupNumber, day, remainingCapacity,
  startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 20,
});
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};
let vite;
let browser;
let origin;

before(async () => {
  vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: process.env.EXTRA_TEST_BROWSER_CHANNEL || "msedge", headless: true });
});

after(async () => {
  await browser?.close();
  await vite?.close();
});

async function openDraft(t, { alternative = true, failOnSubmission, multipleCourses = false, pairedTutorials = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  t.after(() => page.close());
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const submissions = [];
  const selected = [existing];
  const assignments = new Map([[existing.courseOfferingId, { lectureGroupNumber: 1 }]]);
  let version = 1;
  const draft = () => ({ id: "draft1", status: "DRAFT", version, courseIds: selected.map(item => item.courseId) });
  const offeredCandidate = pairedTutorials ? { ...candidate, tutorialHours: 2 } : candidate;
  const availableHours = multipleCourses ? 13 : 9;
  const slots = {
    [existing.courseOfferingId]: [group(1, "MONDAY")],
    [candidate.courseOfferingId]: [group(1, "MONDAY"), group(2, "TUESDAY", alternative ? 5 : 0), group(3, "WEDNESDAY", 0)],
    [full.courseOfferingId]: [group(1, "WEDNESDAY", 0)],
    [overLimit.courseOfferingId]: [group(1, "THURSDAY")],
  };
  if (pairedTutorials) {
    const tutorial = (number, lectureGroupNumber, day) => ({
      ...group(number, day), id: `tutorial-${number}`, type: "TUTORIAL", lectureGroupNumber,
    });
    slots[candidate.courseOfferingId].push(
      tutorial(1, 1, "THURSDAY"),
      tutorial(2, 2, "TUESDAY"),
      tutorial(3, 2, "WEDNESDAY"),
    );
  }
  const courses = multipleCourses ? [offeredCandidate, databases, networks] : [offeredCandidate, full, overLimit];
  if (multipleCourses) {
    slots[databases.courseOfferingId] = [group(2, "WEDNESDAY")];
    slots[networks.courseOfferingId] = [group(2, "THURSDAY")];
  }
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "advisor1", role: "ADVISOR", fullName: "Fixture Advisor" }));
  });
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ body: "", contentType: "text/css" }));
  await page.route("http://localhost:5000/api/**", async route => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { pathname } = new URL(req.url());
    const reply = (json, status = 200) => route.fulfill({ headers, json, status });
    if (pathname === apiPath) {
      return reply({
        student: {
          studentId, fullName: "Fixture Student", studentType: "ADVISING", enrollmentStatus: "ACTIVE",
          currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", schedule: draft(),
          workflow: { status: "DRAFT", label: "Draft" }, pendingRequests: [], advisingReasons: [],
        },
        academicTerm: term, preferences: null, bachelorProject: null, labels: { advisingReasons: {} },
        mandatoryCourses: { candidates: [], removedByApproval: [] },
      });
    }
    if (pathname === "/api/academic-terms") return reply({ terms: [term] });
    if (pathname.endsWith("/current")) {
      return reply({ academicTermId: term.id, scheduleId: "draft1", status: "DRAFT", courses: [], weeklyActivities: [], daysOff: [] });
    }
    if (pathname === `${apiPath}/eligible-courses`) {
      const selectedHours = selected.reduce((sum, item) => sum + item.creditHours, 0);
      return reply({
        academicTerm: term, currentSemester: 5, courses, selectedCourses: selected, mandatoryCourses: [],
        selection: { canAddCourses: true, draft: draft() },
        creditHourSummary: {
          available: true, draftVersion: version, selected: selectedHours, allowed: availableHours,
          remaining: availableHours - selectedHours, reservedForBachelor: 0, standardForCourses: availableHours, extra: 0,
        },
        extraHours: { canRequest: false, courseRequestStatuses: {} },
      });
    }
    if (pathname.endsWith("/slots")) {
      const offeringId = pathname.split("/").at(-2);
      const offered = [existing, ...courses].find(item => item.courseOfferingId === offeringId);
      return reply({
        course: offered, draftVersion: version, groups: slots[offeringId],
        assignment: assignments.get(offeringId) || {},
      });
    }
    if (pathname === `${apiPath}/draft-schedule/courses` && req.method() === "POST") {
      const submission = req.postDataJSON();
      submissions.push(submission);
      if (submission.lectureGroupNumber === 1) return reply({ message: "Timetable clash with existing course." }, 409);
      if (submissions.length === failOnSubmission || submission.version !== version) {
        return reply({ message: "This draft version is stale." }, 409);
      }
      const { courseOffering, lectureGroupNumber, tutorialGroupNumber } = submission;
      selected.push(courses.find(item => item.courseOfferingId === courseOffering));
      assignments.set(courseOffering, { lectureGroupNumber, tutorialGroupNumber });
      version += 1;
      return reply({ message: "Course added.", draft: draft() }, 201);
    }
    return reply({});
  });
  await page.goto(origin + detailsPath);
  return { page, submissions, errors, selected };
}

const expectedSubmission = lectureGroupNumber => ({
  academicTerm: term.id, courseOffering: candidate.courseOfferingId, version: 1, lectureGroupNumber,
});

test("schedule suggestion previews compatible groups and applies only after confirmation", async t => {
  const { page, submissions, errors, selected } = await openDraft(t);
  const suggest = page.getByRole("button", { name: "Suggest schedule", exact: true });
  await suggest.click();
  const dialog = page.getByRole("dialog", { name: "Schedule suggestion" });
  await dialog.getByText("1 course suggested · 4 additional credit hours").waitFor();
  assert.match(await dialog.locator(".advising-suggestion-course-list").innerText(), /Algorithms[\s\S]*Lecture 2/);
  const excluded = await dialog.locator(".advising-suggestion-excluded").innerText();
  assert.match(excluded, /CSEN 502: No clash-free group combination with available seats was found/);
  assert.match(excluded, /CSEN 503: Extra hours are not available/);
  assert.deepEqual(submissions, []);
  await dialog.getByRole("button", { name: "Close schedule suggestion" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(submissions, []);

  await suggest.click();
  await dialog.getByRole("button", { name: "Apply suggestion" }).click();
  await page.getByText("Schedule suggestion applied", { exact: true }).waitFor();
  assert.deepEqual(submissions, [expectedSubmission(2)]);
  assert.deepEqual(selected, [existing, candidate]);
  assert.deepEqual(errors, []);
});

test("a stale draft response stops suggestion application and reports the error", async t => {
  const { page, submissions, errors, selected } = await openDraft(t, { failOnSubmission: 1 });
  await page.getByRole("button", { name: "Suggest schedule" }).click();
  await page.getByRole("dialog", { name: "Schedule suggestion" }).getByRole("button", { name: "Apply suggestion" }).click();
  await page.getByText(/No suggested courses were added.*draft version is stale/).first().waitFor();
  assert.deepEqual(submissions, [expectedSubmission(2)]);
  assert.deepEqual(selected, [existing]);
  assert.deepEqual(errors, []);
});

async function causeClash(page, tutorial = false) {
  const choose = page.getByRole("button", { name: "Choose course groups for Algorithms" });
  const dialog = page.getByRole("dialog", { name: "Algorithms", exact: true });
  await choose.click();
  await dialog.getByRole("combobox", { name: /^Lecture group/ }).selectOption("1");
  if (tutorial) await dialog.getByRole("combobox", { name: /^Tutorial group/ }).selectOption("1");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Add Algorithms to draft", exact: true }).click();
  await page.getByText("Timetable clash with existing course.", { exact: true }).first().waitFor();
  await choose.click();
  return dialog;
}

test("clash resolution applies a free group and omits a full group", async t => {
  const { page, submissions, errors, selected } = await openDraft(t);
  const dialog = await causeClash(page);
  await dialog.getByText("A clash-free group combination with remaining seats is available.").waitFor();
  assert.deepEqual(submissions, [expectedSubmission(1)]);
  await dialog.getByRole("button", { name: "Resolve timetable clash for Algorithms" }).click();
  await page.getByText("CSEN 501 added to draft", { exact: true }).waitFor();
  assert.deepEqual(submissions, [expectedSubmission(1), expectedSubmission(2)]);
  assert.deepEqual(selected, [existing, candidate]);
  assert.deepEqual(errors, []);
});

test("clash resolution stays disabled when all alternatives are full", async t => {
  const { page, submissions, errors, selected } = await openDraft(t, { alternative: false });
  const dialog = await causeClash(page);
  await dialog.getByText(/No lecture, tutorial, and lab group combination has remaining seats/).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Resolve timetable clash for Algorithms" }).isDisabled(), true);
  assert.deepEqual(submissions, [expectedSubmission(1)]);
  assert.deepEqual(selected, [existing]);
  assert.deepEqual(errors, []);
});

test("suggestion applies sequentially, preserves the first save, and stops after a stale second save", async t => {
  const { page, submissions, errors, selected } = await openDraft(t, { multipleCourses: true, failOnSubmission: 2 });
  await page.getByRole("button", { name: "Suggest schedule" }).click();
  const dialog = page.getByRole("dialog", { name: "Schedule suggestion" });
  await dialog.getByText("3 courses suggested · 9 additional credit hours").waitFor();
  await dialog.getByRole("button", { name: "Apply suggestion" }).evaluate(button => {
    button.click();
    button.click();
  });
  await page.getByText(/Added 1 of 3 suggested courses before stopping.*draft version is stale/).first().waitFor();
  assert.deepEqual(submissions, [
    expectedSubmission(2),
    { ...expectedSubmission(2), courseOffering: databases.courseOfferingId, version: 2 },
  ]);
  assert.deepEqual(selected, [existing, candidate]);
  assert.deepEqual(errors, []);
});

test("clash resolution chooses a tutorial linked to the replacement lecture without overlapping it", async t => {
  const { page, submissions, errors } = await openDraft(t, { pairedTutorials: true });
  const dialog = await causeClash(page, true);
  await dialog.getByRole("button", { name: "Resolve timetable clash for Algorithms" }).click();
  await page.getByText("CSEN 501 added to draft", { exact: true }).waitFor();
  assert.deepEqual(submissions, [
    { ...expectedSubmission(1), tutorialGroupNumber: 1 },
    { ...expectedSubmission(2), tutorialGroupNumber: 3 },
  ]);
  assert.deepEqual(errors, []);
});
