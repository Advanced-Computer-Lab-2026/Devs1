#!/usr/bin/env node
// Requirement 59: node scripts/tests/testSuiteReq59.js
// Runs against a unique, temporary MongoDB database (TEST_MONGODB_URI or the
// configured cluster) through the real routes, Joi validators, services and
// models. The application database is never read or written; every document
// in the temporary database is deleted when the suite ends.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const mountApiRoutes = require("../../src/routes");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Schedule = require("../../src/models/Schedule");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");

let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  const databaseName = `devs1_r59_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI.");
  const originalSecret = process.env.JWT_SECRET;
  let server;
  try {
    await mongoose.connect(uri, { dbName: databaseName, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    console.log(`Isolated MongoDB database: ${databaseName}`);

    const save = (Model, data) => new Model(data).save();
    let nextUser = 0;
    const userFixture = (role, input = {}) => {
      nextUser += 1;
      return save(User, { username: `summary-${nextUser}`, fullName: `Summary User ${nextUser}`,
        email: `summary.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture", role, ...input });
    };
    const coordinator = await userFixture("COORDINATOR");
    const administrator = await userFixture("ADMINISTRATOR");
    const advisorUser = await userFixture("ADVISOR");
    const advisor = await save(Advisor, { user: advisorUser._id });
    const removedUser = await userFixture("ADVISOR");
    await save(Advisor, { user: removedUser._id, advisingSystemStatus: "REMOVED" });

    const day = 86400000;
    const termFixture = (academicYear, season, offset) => {
      const now = Date.now() + offset * day;
      return save(AcademicTerm, { academicYear, season,
        termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 150 * day),
        teachingStartDate: new Date(now), teachingEndDate: new Date(now + 100 * day),
        registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
        advisingStartDate: new Date(now - day), advisingDeadline: new Date(now + 20 * day),
        wholeScheduleSwapDeadline: new Date(now + 20 * day) });
    };
    const term = await termFixture("2026/2027", "WINTER", 0);
    const previousTerm = await termFixture("2025/2026", "WINTER", -370);

    const course = (code, name, hours, semester, courseType = "CORE", prerequisites = []) => save(Course, {
      code, name, creditHours: hours, lectureHours: hours, courseType, faculty: "MET", majors: ["CS", "DMET"],
      recommendedSemester: semester, offeringSeasons: [semester % 2 ? "WINTER" : "SPRING"], prerequisites,
    });
    const as = await course("AS 102", "English for Academic Purposes", 2, 1, "HUMA");
    const sm = await course("SM 101", "Scientific Methods", 2, 2, "HUMA", [as._id]);
    const cps = await course("CPS 402", "Communication and Presentation Skills", 2, 3, "HUMA", [sm._id]);
    const rpw = await course("RPW 401", "Research Paper Writing", 2, 4, "HUMA", [cps._id]);
    const curriculum = {
      as, sm, cps, rpw,
      c1: await course("TEST 101", "Core One", 4, 1),
      c3: await course("TEST 301", "Core Three", 4, 3),
      c6: await course("TEST 601", "Core Six", 4, 6),
    };

    let nextStudent = 59000;
    const scenario = async ({ semester = 8, grade = "B", overrides = {}, student: input = {}, schedule } = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT");
      const student = await save(Student, { user: user._id, studentId: `90-${nextStudent}`, faculty: "MET",
        studentType: "ADVISING", major: "CS", currentSemester: semester, gpa: 2,
        academicStanding: "GOOD_ACADEMIC_STANDING", advisingReasons: ["TRANSFER_STUDENT"], ...input });
      for (const [key, catalogueCourse] of Object.entries(curriculum)) {
        for (const attempt of overrides[key] ?? [{ status: "COMPLETED", grade }]) {
          await save(AcademicRecord, { student: student._id, course: catalogueCourse._id, academicTerm: previousTerm._id,
            creditHours: catalogueCourse.creditHours, ...attempt });
        }
      }
      const saved = schedule ? await save(Schedule, { student: student._id, academicTerm: term._id,
        scheduleType: "ADVISING", version: 1, entries: [], registeredCreditHours: 0, ...schedule }) : null;
      return { user, student, schedule: saved };
    };
    const failed = [{ status: "FAILED", grade: "F" }];

    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(express.json());
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, actor = coordinator, body, method = body === undefined ? "GET" : "POST") => {
      const response = await fetch(`${baseUrl}${url}`, { method,
        headers: { "Content-Type": "application/json", ...(actor ? { Authorization: `Bearer ${token(actor)}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, data: await response.json() };
    };
    const summary = (studentId, actor = coordinator) =>
      request(`/api/advising-students/${studentId}/advising-summary`, actor);

    await check("Advisors, Coordinators and Administrators can view the summary; others cannot", async () => {
      const fixture = await scenario();
      for (const actor of [advisorUser, coordinator, administrator]) {
        const response = await summary(fixture.student.studentId, actor);
        assert.equal(response.status, 200, `${actor.role}: ${JSON.stringify(response.data)}`);
        assert.equal(response.data.student.studentId, fixture.student.studentId);
      }
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [removedUser, 403]]) {
        assert.equal((await summary(fixture.student.studentId, actor)).status, status);
      }
      // Administrators still cannot open the full advising details or change a draft.
      assert.equal((await request(`/api/advising-students/${fixture.student.studentId}`, administrator)).status, 403);
      assert.equal((await request(`/api/advising-students/${fixture.student.studentId}/draft-schedule`, administrator,
        { academicTerm: String(term._id) })).status, 403);
    });

    await check("Joi and lookups reject malformed, unknown and normal-student IDs", async () => {
      assert.equal((await summary("bad-id")).status, 400);
      assert.equal((await summary("6412345")).status, 400);
      assert.equal((await summary("90-99999")).status, 404);
      const normal = await scenario({ student: { studentType: "NORMAL", advisingReasons: [] } });
      assert.equal((await summary(normal.student.studentId)).status, 404);
    });

    await check("standard allowances follow the semester table and probation takes 25% off, rounded up", async () => {
      const expected = { 3: [34, 26], 4: [34, 26], 5: [30, 23], 6: [30, 23], 7: [28, 21], 8: [24, 18], 9: [24, 18], 10: [24, 18] };
      for (const [semester, [normal, probation]] of Object.entries(expected)) {
        const good = (await summary((await scenario({ semester: Number(semester) })).student.studentId)).data.creditHourAllowance;
        assert.deepEqual(good, { currentSemester: Number(semester), standardHours: normal, allowedHours: normal,
          probation: false, canReceiveIncrease: true });
        // D+ is exactly 3.70, the probation threshold on the GUC scale.
        const weak = (await summary((await scenario({ semester: Number(semester), grade: "D+" })).student.studentId)).data.creditHourAllowance;
        assert.deepEqual(weak, { currentSemester: Number(semester), standardHours: normal, allowedHours: probation,
          probation: true, canReceiveIncrease: false });
      }
      for (const semester of [1, 2]) {
        const early = (await summary((await scenario({ semester })).student.studentId)).data.creditHourAllowance;
        assert.equal(early.allowedHours, null);
        assert.equal(early.canReceiveIncrease, false);
      }
    });

    await check("probation comes from the transcript GPA, not the stored standing", async () => {
      const storedGood = await scenario({ grade: "D", student: { academicStanding: "GOOD_ACADEMIC_STANDING", gpa: 2 } });
      assert.equal((await summary(storedGood.student.studentId)).data.creditHourAllowance.probation, true);
      const storedProbation = await scenario({ grade: "A", student: { academicStanding: "PROBATION", gpa: 4 } });
      const allowance = (await summary(storedProbation.student.studentId)).data.creditHourAllowance;
      assert.equal(allowance.probation, false);
      assert.equal(allowance.allowedHours, 24);
      // A passed retake replaces the failure in the GPA (latest attempt only).
      const retaken = await scenario({ overrides: { c3: [...failed, { status: "COMPLETED", grade: "B", academicTerm: term._id, attemptType: "REGULAR" }] } });
      assert.equal((await summary(retaken.student.studentId)).data.creditHourAllowance.probation, false);
    });

    await check("advising reasons are listed with the requirement's wording", async () => {
      const fixture = await scenario({ student: { advisingReasons: ["PROBATION", "MORE_THAN_TWO_FAILED_COURSES",
        "UNATTENDED_COURSES", "UNDECLARED_MAJOR", "TRANSFER_STUDENT"] } });
      assert.deepEqual((await summary(fixture.student.studentId)).data.advisingReasons, [
        { value: "PROBATION", label: "Probation" },
        { value: "MORE_THAN_TWO_FAILED_COURSES", label: "More than two failed courses in a season" },
        { value: "UNATTENDED_COURSES", label: "Unattended courses" },
        { value: "UNDECLARED_MAJOR", label: "Undeclared CS or DMET major" },
        { value: "TRANSFER_STUDENT", label: "Transfer from another major or university" },
      ]);
      const none = await scenario({ student: { advisingReasons: [] } });
      assert.deepEqual((await summary(none.student.studentId)).data.advisingReasons, []);
    });

    await check("schedule status is derived from the draft, approvals, settlement and processing", async () => {
      const statusOf = async (fixture) => (await summary(fixture.student.studentId)).data.workflow.status;
      assert.equal(await statusOf(await scenario()), "NOT_STARTED");
      assert.equal(await statusOf(await scenario({ schedule: { status: "DRAFT" } })), "DRAFT");
      assert.equal(await statusOf(await scenario({ schedule: { status: "PROCESSED" } })), "PROCESSED");
      const extraHours = (fixture, input) => save(ExtraHoursRequest, { student: fixture.student._id,
        requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems: [{ course: curriculum.c6._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
        totalRequestedHours: 2, standardCreditHourAllowance: 24, totalAllowedCreditHours: 26, totalCost: 1600,
        eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 24,
          resultingCreditHours: 26, maximumCreditHours: 27, eligible: true }, ...input });
      const pending = await scenario({ schedule: { status: "DRAFT" } });
      await extraHours(pending, {});
      assert.equal(await statusOf(pending), "PENDING_APPROVAL");
      const awaiting = await scenario({ schedule: { status: "DRAFT" } });
      await extraHours(awaiting, { decisionStatus: "APPROVED", decidedBy: coordinator._id, decidedAt: new Date(),
        settlementStatus: "AWAITING_PAYMENT_CHOICE" });
      const response = await summary(awaiting.student.studentId, administrator);
      assert.equal(response.data.workflow.status, "AWAITING_PAYMENT_CHOICE");
      assert.equal(response.data.workflow.waitingOn, "STUDENT");
      // The status cannot be supplied by staff: Joi rejects it on the draft endpoint.
      const fresh = await scenario();
      const attempt = await request(`/api/advising-students/${fresh.student.studentId}/draft-schedule`, advisorUser,
        { academicTerm: String(term._id), status: "PROCESSED" });
      assert.equal(attempt.status, 400);
      assert.equal(await Schedule.countDocuments({ student: fresh.student._id }), 0);
    });

    await check("bachelor-project eligibility follows semesters 1-6, English and the two-failure rule", async () => {
      const eligibility = async (input) => (await summary((await scenario(input)).student.studentId)).data.bachelorProject;
      assert.deepEqual(await eligibility({}), { eligible: true, reasons: [], failedCourses: [] });
      const twoFailed = await eligibility({ overrides: { c3: failed, c6: failed } });
      assert.equal(twoFailed.eligible, true);
      assert.deepEqual(twoFailed.failedCourses.map((item) => item.code), ["TEST 301", "TEST 601"]);
      const threeFailed = await eligibility({ overrides: { c1: failed, c3: failed, c6: failed } });
      assert.equal(threeFailed.eligible, false);
      assert.match(threeFailed.reasons.join(" "), /More than two failed/);
      const noRpw = await eligibility({ overrides: { rpw: [] } });
      assert.equal(noRpw.eligible, false);
      assert.match(noRpw.reasons.join(" "), /RPW 401/);
      // A failed English course is not tolerated even when it is the only failure.
      const failedEnglish = await eligibility({ overrides: { cps: failed } });
      assert.equal(failedEnglish.eligible, false);
    });

    await check("the Advisor details response carries the same summary", async () => {
      const fixture = await scenario({ semester: 5, grade: "D+", schedule: { status: "DRAFT" } });
      const details = await request(`/api/advising-students/${fixture.student.studentId}`, advisorUser);
      assert.equal(details.status, 200);
      const direct = (await summary(fixture.student.studentId, advisorUser)).data;
      for (const key of ["advisingReasons", "creditHourAllowance", "workflow", "bachelorProject"]) {
        assert.deepEqual(details.data.advisingSummary[key], direct[key], key);
      }
      assert.equal(details.data.advisingSummary.creditHourAllowance.allowedHours, 23);
      assert.deepEqual(details.data.student.workflow, direct.workflow);
    });

    console.log(`${passed} requirement-59 checks passed (isolated MongoDB).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName &&
          /^devs1_r59_test_[a-f0-9]{20}$/.test(databaseName)) {
        await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
        const remaining = (await Promise.all(Object.values(mongoose.models).map((model) => model.countDocuments({}))))
          .reduce((total, count) => total + count, 0);
        if (remaining) throw new Error(`${remaining} documents remain in ${databaseName}.`);
        // The cluster user cannot drop databases, and empty collections still
        // count toward the cluster's collection limit, so drop each one.
        const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
        for (const { name } of collections) await mongoose.connection.db.dropCollection(name);
        console.log(`Cleaned and dropped ${collections.length} collections: ${databaseName}`);
      }
    } finally {
      await mongoose.disconnect();
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
