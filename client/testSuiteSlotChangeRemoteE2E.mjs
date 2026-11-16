// Authenticated browser verification against the configured remote MongoDB.
// Read-only checks use existing records. Mutating journeys create records with
// unique IDs in devs1 and clean up only those records after verification.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL(".", import.meta.url));
require("../server/node_modules/dotenv").config({ path: path.join(root, "../server/.env") });
const mongoose = require("../server/node_modules/mongoose");
const bcrypt = require("../server/node_modules/bcryptjs");
const { buildApp, counts, models } = require("../server/scripts/tests/helpers/slotChangeTestDb.js");
const Notification = require("../server/src/models/Notification.js");
const { getCurrentActiveAcademicTerm } = require("../server/src/services/academicTermService.js");

const remoteUri = process.env.MONGODB_URI;
if (!remoteUri || !/^mongodb\+srv:\/\//.test(remoteUri)) {
  throw new Error("A remote MongoDB Atlas URI is required in server/.env.");
}
const sharedDatabase = new URL(remoteUri).pathname.slice(1);
if (sharedDatabase !== "devs1") throw new Error("Expected the configured shared database to be devs1.");
const password = "Test1234!";
let backend;
let vite;
let browser;
let checks = 0;
const created = { users: [], students: [], advisors: [], assignments: [], courses: [], offerings: [], schedules: [] };

const seedScopedFixture = async () => {
  const term = await getCurrentActiveAcademicTerm();
  assert.ok(term && new Date(term.advisingDeadline) > new Date(), "An open advising term is required.");
  const suffix = Math.floor(100000 + Math.random() * 900000);
  const studentId = `98-${String(suffix).slice(1)}`;
  const hash = await bcrypt.hash(password, 10);
  const makeUser = async (role, name, label) => {
    const domain = role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg";
    const user = await models.User.create({ username: `sc_e2e_${label}_${suffix}`, fullName: name,
      email: `sc.e2e.${label}.${suffix}@${domain}`, passwordHash: hash, role, accountStatus: "ACTIVE" });
    created.users.push(user._id);
    return user;
  };
  const makeCourse = async (code, tutorialHours = 0) => {
    const course = await models.Course.create({ code, name: `Slot change browser course ${code}`,
      courseType: "CORE", recommendedSemester: 5, majors: ["CS"], offeringSeasons: [term.season],
      lectureHours: 2, tutorialHours, labHours: 0, creditHours: 2 + tutorialHours });
    created.courses.push(course._id);
    return course;
  };
  const makeOffering = async (course, groups) => {
    const offering = await models.CourseOffering.create({ course: course._id, academicTerm: term._id,
      publicationStatus: "PUBLISHED", groups });
    created.offerings.push(offering._id);
    return offering;
  };
  const lecture = (groupNumber, day, extra = {}) => ({ type: "LECTURE", major: "CS", groupNumber,
    day, startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 10,
    assignedStudentCount: 5, ...extra });
  const tutorial = (groupNumber, lectureGroupNumber, day, extra = {}) => ({ type: "TUTORIAL", major: "CS",
    groupNumber, lectureGroupNumber, day, startTime: "10:00", endTime: "11:30", room: "c2.101",
    maximumCapacity: 10, assignedStudentCount: 5, ...extra });
  const cA = await makeCourse(`E2E${suffix}1`);
  const cB = await makeCourse(`E2E${suffix}2`);
  const cT = await makeCourse(`E2E${suffix}3`, 2);
  const offA = await makeOffering(cA, [lecture(1, "MONDAY"), lecture(2, "TUESDAY", { assignedStudentCount: 9 }),
    lecture(3, "WEDNESDAY", { assignedStudentCount: 10 }), lecture(4, "THURSDAY")]);
  const offB = await makeOffering(cB, [lecture(1, "THURSDAY", { room: "H5" })]);
  const offT = await makeOffering(cT, [lecture(1, "SATURDAY", { room: "H3" }),
    lecture(2, "SATURDAY", { startTime: "10:00", endTime: "11:30", room: "H4" }),
    tutorial(1, 1, "SUNDAY"), tutorial(2, 1, "SUNDAY", { startTime: "11:45", endTime: "13:15", room: "c2.102" }),
    tutorial(3, 2, "SUNDAY", { startTime: "13:45", endTime: "15:15", room: "c2.103" })]);
  const su = await makeUser("STUDENT", "Slot Change E2E Student", "student");
  const nu = await makeUser("STUDENT", "Slot Change E2E Normal", "normal");
  const au = await makeUser("ADVISOR", "Slot Change E2E Advisor", "advisor");
  const ou = await makeUser("ADVISOR", "Slot Change E2E Other Advisor", "outsider");
  const student = await models.Student.create({ user: su._id, studentId, studentType: "ADVISING", major: "CS",
    gpa: 2, currentSemester: 5, academicStanding: "GOOD_ACADEMIC_STANDING", studyGroup: "1" });
  created.students.push(student._id);
  const normal = await models.Student.create({ user: nu._id, studentId: `97-${String(suffix).slice(1)}`,
    studentType: "NORMAL", major: "CS", gpa: 2, currentSemester: 5,
    academicStanding: "GOOD_ACADEMIC_STANDING", studyGroup: "1" });
  created.students.push(normal._id);
  const advisor = await models.Advisor.create({ user: au._id, advisingSystemStatus: "ACTIVE" });
  created.advisors.push(advisor._id);
  const outsider = await models.Advisor.create({ user: ou._id, advisingSystemStatus: "ACTIVE" });
  created.advisors.push(outsider._id);
  const assignment = await models.AdvisorAssignment.create({ student: student._id, advisor: advisor._id, status: "ACTIVE" });
  created.assignments.push(assignment._id);
  const schedule = await models.Schedule.create({ student: student._id, academicTerm: term._id, scheduleType: "ADVISING",
    status: "READY_FOR_STUDENT_REVIEW", registeredCreditHours: 8, entries: [
      { course: cA._id, courseOffering: offA._id, lectureGroupNumber: 1, creditHours: 2 },
      { course: cB._id, courseOffering: offB._id, lectureGroupNumber: 1, creditHours: 2 },
      { course: cT._id, courseOffering: offT._id, lectureGroupNumber: 1, tutorialGroupNumber: 1, creditHours: 4 },
    ] });
  created.schedules.push(schedule._id);
  return { studentId, students: { s1: student }, schedules: { sch1: schedule },
    offerings: { offT }, courses: { cA, cT }, emails: { student: su.email, advisor: au.email,
      outsider: ou.email, normal: nu.email, coordinator: "coordinator@guc.edu.eg" } };
};

const cleanupScopedFixture = async () => {
  if (mongoose.connection.readyState !== 1 || mongoose.connection.db.databaseName !== "devs1") return;
  const requests = await models.SlotChangeRequest.find({ student: { $in: created.students } }).select("_id").lean();
  await Notification.deleteMany({ $or: [
    { recipient: { $in: created.users } },
    { "relatedEntity.entityType": "SlotChangeRequest", "relatedEntity.entityId": { $in: requests.map((r) => r._id) } },
  ] });
  await models.SlotChangeRequest.deleteMany({ student: { $in: created.students } });
  await models.Schedule.deleteMany({ _id: { $in: created.schedules } });
  await models.AdvisorAssignment.deleteMany({ _id: { $in: created.assignments } });
  await models.Advisor.deleteMany({ _id: { $in: created.advisors } });
  await models.Student.deleteMany({ _id: { $in: created.students } });
  await models.CourseOffering.deleteMany({ _id: { $in: created.offerings } });
  await models.Course.deleteMany({ _id: { $in: created.courses } });
  await models.User.deleteMany({ _id: { $in: created.users } });
  const left = await Promise.all([
    Notification.countDocuments({ recipient: { $in: created.users } }),
    models.SlotChangeRequest.countDocuments({ student: { $in: created.students } }),
    models.Schedule.countDocuments({ _id: { $in: created.schedules } }),
    models.CourseOffering.countDocuments({ _id: { $in: created.offerings } }),
    models.Course.countDocuments({ _id: { $in: created.courses } }),
    models.Student.countDocuments({ _id: { $in: created.students } }),
    models.User.countDocuments({ _id: { $in: created.users } }),
  ]);
  assert.deepEqual(left, [0, 0, 0, 0, 0, 0, 0], "Scoped remote fixture cleanup was incomplete.");
  console.log("PASS scoped remote fixture cleanup");
};

const check = async (label, action) => {
  await action();
  checks += 1;
  console.log(`PASS ${label}`);
};

try {
  vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  browser = await chromium.launch({ headless: true });
  const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const startBackend = async () => {
    backend = await new Promise((resolve) => {
      const listener = buildApp().listen(0, "127.0.0.1", () => resolve(listener));
    });
  };
  const stopBackend = async () => {
    if (backend) await new Promise((resolve) => backend.close(resolve));
    backend = null;
  };
  const login = async (email) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    await context.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
    await context.route("http://localhost:5000/api/**", async (route) => {
      try {
        if (route.request().method() === "OPTIONS") return await route.fulfill({ status: 204,
          headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS" }, body: "" });
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `http://127.0.0.1:${backend.address().port}${url.pathname}${url.search}` });
        return await route.fulfill({ response, headers: { ...response.headers(), "access-control-allow-origin": "*" } });
      } catch (error) {
        if (/Target page, context or browser has been closed|Route is already handled/.test(error.message)) return;
        throw error;
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${webUrl}/login`);
    await page.getByLabel("GUC email").fill(email);
    await page.getByLabel("Password").fill(password);
    const result = page.waitForResponse((response) => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
    await page.getByRole("button", { name: /Log in/ }).click();
    assert.equal((await result).status(), 200, `login failed for ${email}`);
    await page.waitForURL("**/home");
    return { page, context };
  };
  const visit = (page, target) => page.goto(`${webUrl}${target}`);
  const close = async (...sessions) => {
    for (const session of sessions) if (session) {
      await session.context.unrouteAll({ behavior: "ignoreErrors" });
      await session.context.close();
    }
  };

  // The shared devs1 database is only read. No test request or account is made there.
  await mongoose.connect(remoteUri, { serverSelectionTimeoutMS: 10000 });
  await startBackend();
  let coordinator;
  let student;
  let normal;
  try {
    coordinator = await login("coordinator@guc.edu.eg");
    await check("shared devs1: Coordinator signs in and reads the persisted slot-change list", async () => {
      await visit(coordinator.page, "/advising/slot-change-requests");
      await coordinator.page.getByRole("heading", { name: "Slot-Change Requests" }).waitFor();
      const expected = await models.SlotChangeRequest.countDocuments();
      await coordinator.page.getByText(`${expected} ${expected === 1 ? "request" : "requests"}`, { exact: true }).first().waitFor();
    });
    student = await login("ahmed.sadikaly@student.guc.edu.eg");
    await check("shared devs1: Advising Student reads request history", async () => {
      await visit(student.page, "/my/slot-change-requests");
      await student.page.getByRole("heading", { name: "My slot-change requests." }).waitFor();
      await student.page.getByText("Loading your requests...").waitFor({ state: "hidden" });
    });
    normal = await login("nour.normal@student.guc.edu.eg");
    await check("shared devs1: Normal Student has no staff request access", async () => {
      await visit(normal.page, "/advising/slot-change-requests");
      await normal.page.waitForURL("**/home");
    });
  } finally {
    await close(coordinator, student, normal);
  }

  const fixture = await seedScopedFixture();
  const { studentId } = fixture;
  const codeA = fixture.courses.cA.code;
  const codeT = fixture.courses.cT.code;
  let s1;
  let advisor;
  let staff;
  let outsider;
  let normalStudent;
  try {
    s1 = await login(fixture.emails.student);
    advisor = await login(fixture.emails.advisor);
    staff = await login(fixture.emails.coordinator);
    outsider = await login(fixture.emails.outsider);
    normalStudent = await login(fixture.emails.normal);

    await check("Req 40: student submits a lecture request with a preference note", async () => {
      await visit(s1.page, "/my/schedule");
      const select = s1.page.locator("#slot-change-slot");
      await select.waitFor();
      const option = (await select.locator("option").allTextContents()).find((label) => label.includes(codeA) && label.includes("Lecture group 1"));
      assert.ok(option);
      await select.selectOption({ label: option });
      await s1.page.locator("#slot-change-note").fill("Prefer Tuesday group 2");
      await s1.page.getByRole("button", { name: "Submit request" }).click();
      await s1.page.getByText(/is awaiting a decision/).waitFor();
      const request = await models.SlotChangeRequest.findOne({ student: fixture.students.s1._id, componentType: "LECTURE", status: "PENDING" }).lean();
      assert.equal(request?.preferenceNote, "Prefer Tuesday group 2");
    });
    await check("Req 41: student sees persisted Pending status and preference", async () => {
      await visit(s1.page, "/my/slot-change-requests");
      await s1.page.getByText("Prefer Tuesday group 2").waitFor();
      await s1.page.getByText("PENDING", { exact: true }).first().waitFor();
    });
    await check("Req 42: student withdraws Pending request and cannot withdraw it again", async () => {
      await s1.page.getByRole("button", { name: "Withdraw request" }).click();
      await s1.page.getByText("WITHDRAWN", { exact: true }).waitFor();
      assert.equal((await models.SlotChangeRequest.findOne({ student: fixture.students.s1._id, componentType: "LECTURE" }).lean()).status, "WITHDRAWN");
      assert.equal(await s1.page.getByRole("button", { name: "Withdraw request" }).count(), 0);
    });
    await check("Req 40: student can submit a new lecture request after withdrawal", async () => {
      await visit(s1.page, "/my/schedule");
      const select = s1.page.locator("#slot-change-slot");
      await select.waitFor();
      const option = (await select.locator("option").allTextContents()).find((label) => label.includes(codeA) && label.includes("Lecture group 1"));
      await select.selectOption({ label: option });
      await s1.page.getByRole("button", { name: "Submit request" }).click();
      await s1.page.getByText(/is awaiting a decision/).waitFor();
      assert.equal(await models.SlotChangeRequest.countDocuments({ student: fixture.students.s1._id, componentType: "LECTURE", status: "PENDING" }), 1);
    });
    await check("Req 40: student submits a separate tutorial request", async () => {
      const select = s1.page.locator("#slot-change-slot");
      const option = (await select.locator("option").allTextContents()).find((label) => label.includes(codeT) && label.includes("Tutorial group 1"));
      await select.selectOption({ label: option });
      const submitted = s1.page.waitForResponse((response) => response.url().endsWith("/api/slot-change-requests") &&
        response.request().method() === "POST");
      await s1.page.getByRole("button", { name: "Submit request" }).click();
      assert.equal((await submitted).status(), 201);
      await s1.page.getByText(/is awaiting a decision/).waitFor();
      assert.equal(await models.SlotChangeRequest.countDocuments({ student: fixture.students.s1._id, componentType: "TUTORIAL", status: "PENDING" }), 1);
    });

    await check("Req 43: assigned Advisor sees requests; other Advisor sees none", async () => {
      await visit(advisor.page, "/advising/slot-change-requests");
      await advisor.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).waitFor();
      await visit(outsider.page, "/advising/slot-change-requests");
      await outsider.page.getByText("No slot-change requests found matching your query or filters.").waitFor();
    });
    await check("Req 44: Coordinator searches by student ID, name and course code", async () => {
      await visit(staff.page, "/advising/slot-change-requests");
      await staff.page.getByRole("button", { name: "Open filters" }).click();
      const panel = staff.page.getByRole("complementary", { name: "Filters" });
      await panel.getByRole("searchbox").fill(studentId);
      await panel.getByRole("button", { name: "Search", exact: true }).click();
      await staff.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).waitFor();
      await panel.getByRole("searchbox").fill(codeT);
      await panel.getByRole("button", { name: "Search", exact: true }).click();
      await staff.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).waitFor();
      await panel.getByRole("searchbox").fill("Slot Change E2E Student");
      await panel.getByRole("button", { name: "Search", exact: true }).click();
      await staff.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).waitFor();
    });
    await check("Req 45: Coordinator combines status, Advisor, course and date filters", async () => {
      const panel = staff.page.getByRole("complementary", { name: "Filters" });
      await panel.getByRole("button", { name: "PENDING" }).click();
      const advisorOption = panel.getByLabel("Advisor").locator("option", { hasText: "Slot Change E2E Advisor" });
      await advisorOption.waitFor({ state: "attached" });
      await panel.getByLabel("Advisor").selectOption(await advisorOption.getAttribute("value"));
      await panel.getByRole("combobox", { name: /Course/ }).selectOption(codeT);
      const pending = await models.SlotChangeRequest.findOne({ student: fixture.students.s1._id, componentType: "TUTORIAL", status: "PENDING" }).lean();
      await panel.getByLabel("Submitted on").fill(pending.submittedAt.toISOString().slice(0, 10));
      await staff.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).waitFor();
    });
    await check("Req 46 and 47: filtered request opens details and live comparison", async () => {
      await staff.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).click();
      const dialog = staff.page.getByRole("dialog", { name: /Slot-change request/ });
      await dialog.getByText("Slot Change E2E Student").waitFor();
      await dialog.getByRole("button", { name: "Compare alternatives" }).click();
      const comparison = staff.page.getByRole("dialog", { name: "Slot comparison" });
      await comparison.getByRole("rowheader", { name: "Current group 1" }).waitFor();
      await comparison.getByRole("rowheader", { name: "Group 3" }).waitFor();
      await staff.page.keyboard.press("Escape");
    });
    await check("Req 48: Advisor approves a tutorial move across lecture groups atomically", async () => {
      const dialog = advisor.page.getByRole("dialog", { name: /Slot-change request/ });
      await advisor.page.getByRole("button", { name: `Open details for ${studentId} ${codeT} TUTORIAL request` }).click();
      await dialog.getByLabel("Approve and choose the replacement tutorial group").check();
      const destination = dialog.locator('input[name="slot-change-replacement"][value="3"]');
      await destination.waitFor();
      assert.equal(await destination.isDisabled(), false);
      await destination.check();
      await dialog.getByLabel("Response note (optional)").fill("Moved to tutorial group 3");
      await dialog.getByRole("button", { name: /Approve.*move to group 3/ }).click();
      await dialog.getByText("can no longer be decided").waitFor();
      const saved = await models.Schedule.findById(fixture.schedules.sch1._id).lean();
      assert.equal(saved.status, "READY_FOR_STUDENT_REVIEW");
      assert.equal(saved.entries[2].lectureGroupNumber, 1);
      assert.equal(saved.entries[2].tutorialGroupNumber, 3);
      assert.deepEqual(await counts(fixture.offerings.offT._id, "TUTORIAL", 1), [4]);
      assert.deepEqual(await counts(fixture.offerings.offT._id, "TUTORIAL", 3), [6]);
    });
    await check("Req 48 and 41: student sees approved replacement and changed schedule", async () => {
      await visit(s1.page, "/my/slot-change-requests");
      await s1.page.getByText("Approved replacement slot").waitFor();
      await s1.page.getByText("Moved to tutorial group 3").waitFor();
      await visit(s1.page, "/my/schedule");
      await s1.page.waitForFunction((code) => [...document.querySelectorAll("#slot-change-slot option")]
        .some((option) => option.textContent.includes(code) && option.textContent.includes("Tutorial group 3")), codeT);
    });
    await check("Req 47 and 48: full and clash data are shown before Coordinator rejection", async () => {
      await visit(staff.page, "/advising/slot-change-requests");
      const row = staff.page.getByRole("row").filter({ hasText: codeA }).filter({ hasText: "PENDING" });
      await row.getByRole("button", { name: `Compare alternatives for ${studentId} ${codeA} LECTURE` }).click();
      const comparison = staff.page.getByRole("dialog", { name: "Slot comparison" });
      await comparison.getByRole("rowheader", { name: "Alternative group 2" }).waitFor();
      await comparison.getByRole("row").filter({ hasText: "Alternative group 2" }).getByText("1 remaining").waitFor();
      await comparison.getByRole("row").filter({ hasText: "Alternative group 3" }).getByText("Full").waitFor();
      await comparison.getByRole("row").filter({ hasText: "Alternative group 4" }).getByText(fixture.courses.cA.code.replace(/1$/, "2"), { exact: false }).waitFor();
      await staff.page.keyboard.press("Escape");
      await row.getByRole("button", { name: `Open details for ${studentId} ${codeA} LECTURE request` }).click();
      const dialog = staff.page.getByRole("dialog", { name: /Slot-change request/ });
      await dialog.getByLabel("Reject and keep the current slot").check();
      await dialog.getByLabel("Response note (optional)").fill("No suitable lecture group");
      await dialog.getByRole("button", { name: "Reject request" }).click();
      await dialog.getByText("can no longer be decided").waitFor();
      assert.equal(await models.SlotChangeRequest.countDocuments({ student: fixture.students.s1._id, componentType: "LECTURE", status: "REJECTED" }), 1);
    });
    await check("Req 41: student sees rejected status and Coordinator response", async () => {
      await visit(s1.page, "/my/slot-change-requests");
      await s1.page.getByText("No suitable lecture group").waitFor();
      await s1.page.getByText("REJECTED", { exact: true }).waitFor();
    });
    await check("authorization: Normal Student cannot submit a slot-change request", async () => {
      await visit(normalStudent.page, "/my/schedule");
      assert.equal(await normalStudent.page.getByRole("region", { name: "Request a slot change" }).count(), 0);
    });
  } finally {
    await close(s1, advisor, staff, outsider, normalStudent);
  }
  console.log(`Remote MongoDB browser journey: ${checks} checks passed.`);
} finally {
  if (browser) await browser.close();
  if (vite) await vite.close();
  if (backend) await new Promise((resolve) => backend.close(resolve));
  await new Promise((resolve) => setTimeout(resolve, 750));
  try { await cleanupScopedFixture(); }
  catch (error) { console.error(`Remote fixture cleanup failed: ${error.message}`); process.exitCode = 1; }
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
