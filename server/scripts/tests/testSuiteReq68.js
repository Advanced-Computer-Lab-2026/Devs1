#!/usr/bin/env node
// Requirement 68: node scripts/tests/testSuiteReq68.js
// Runs against a unique, temporary MongoDB database (TEST_MONGODB_URI or the
// configured URI with a different database name), because the requirement 69
// decision it checks against uses a real transaction. The application database
// is never read, seeded or cleared; the temporary collections are dropped.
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
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");

const id = () => new mongoose.Types.ObjectId();
const snapshot = (value) => JSON.parse(JSON.stringify(value));
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  const databaseName = `devs1_r68_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const originalSecret = process.env.JWT_SECRET;
  let server;
  try {
    const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
    assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for the isolated test database.");
    await mongoose.connect(uri, { dbName: databaseName, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    console.log(`Isolated MongoDB database: ${databaseName}`);

    const save = async (Model, data) => {
      const document = new Model(data);
      await document.save();
      return document;
    };
    let nextUser = 0;
    const userFixture = (role, input = {}) => {
      nextUser += 1;
      return save(User, { username: `sample-details-${nextUser}`, fullName: `Sample User ${nextUser}`,
        email: `details.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture", role, ...input });
    };
    const coordinator = await userFixture("COORDINATOR", { fullName: "Sample Coordinator" });
    const administrator = await userFixture("ADMINISTRATOR");
    const advisorUser = await userFixture("ADVISOR", { fullName: "Mona Sample Advisor", email: "mona.details@guc.edu.eg" });
    const advisor = await save(Advisor, { user: advisorUser._id });

    const day = 86400000;
    const termFixture = (academicYear, season, offset) => {
      const now = Date.now() + offset * day;
      return save(AcademicTerm, { academicYear, season,
        termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 80 * day),
        teachingStartDate: new Date(now), teachingEndDate: new Date(now + 70 * day),
        registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
        advisingStartDate: new Date(now - day), advisingDeadline: new Date(now + 20 * day),
        wholeScheduleSwapDeadline: new Date(now + 20 * day) });
    };
    const term = await termFixture("2026/2027", "WINTER", 0);
    const nextTerm = await termFixture("2026/2027", "SPRING", 120);
    const earlierTerm = await termFixture("2024/2025", "SPRING", -560);
    const previousTerm = await termFixture("2025/2026", "SPRING", -200);

    let nextCourse = 680;
    const course = () => {
      nextCourse += 1;
      return save(Course, { code: `CSEN ${nextCourse}`, name: `Sample Course ${nextCourse}`, creditHours: 4,
        lectureHours: 4, courseType: "CORE", faculty: "MET", majors: ["CS"], recommendedSemester: 4, offeringSeasons: ["SPRING"] });
    };
    const record = (student, recordedCourse, input = {}) => save(AcademicRecord, { student: student._id,
      course: recordedCourse._id, academicTerm: previousTerm._id, status: "FAILED", grade: "F",
      creditHours: recordedCourse.creditHours, attemptType: "REGULAR", ...input });
    let nextStudent = 68000;
    const draft = (student, entryCourses, input = {}) => save(Schedule, { student: student._id, academicTerm: term._id,
      scheduleType: "ADVISING", status: "DRAFT", version: 2,
      entries: entryCourses.map((entryCourse) => ({ course: entryCourse._id, courseOffering: id(), creditHours: 4, isMandatory: true })),
      registeredCreditHours: entryCourses.length * 4, ...input });

    // A student who failed a course twice (regular exam, then first makeup in
    // an earlier term), failed it again last term, and has it in two drafts.
    const scenario = async () => {
      nextStudent += 1;
      const user = await userFixture("STUDENT", { fullName: `Student ${nextStudent}` });
      const student = await save(Student, { user: user._id, studentId: `90-${nextStudent}`, faculty: "MET",
        studentType: "ADVISING", major: "CS", currentSemester: 6, gpa: 3, academicStanding: "GOOD_ACADEMIC_STANDING" });
      const failed = await course();
      const other = await course();
      await record(student, failed, { academicTerm: previousTerm._id });
      await record(student, failed, { academicTerm: earlierTerm._id, attemptType: "FIRST_MAKEUP" });
      await record(student, failed, { academicTerm: earlierTerm._id });
      const currentDraft = await draft(student, [failed, other]);
      const nextDraft = await draft(student, [failed], { academicTerm: nextTerm._id });
      const processed = await save(Schedule, { student: student._id, academicTerm: previousTerm._id, scheduleType: "ADVISING",
        status: "PROCESSED", version: 1, entries: [{ course: failed._id, courseOffering: id(), creditHours: 4 }], registeredCreditHours: 4 });
      const withoutCourse = await draft(student, [other], { academicTerm: earlierTerm._id });
      const request = await save(MandatoryCourseRemovalRequest, { student: student._id, course: failed._id, advisor: advisor._id,
        reasonType: "MAKEUP_ELIGIBILITY", reason: "The second makeup has not been taken yet.",
        submittedAt: new Date("2026-10-12T09:30:00Z") });
      return { user, student, failed, other, currentDraft, nextDraft, processed, withoutCourse, request };
    };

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
    const base = "/api/coordinator/mandatory-course-removal-requests";
    const details = (requestId, actor) => request(`${base}/${requestId}`, actor);
    const decide = (requestId, status) => request(`${base}/${requestId}/decision`, coordinator,
      { status, responseNote: `${status} after reviewing the transcript.` }, "PATCH");

    await check("only Coordinators can open a removal request's details", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [advisorUser, 403], [administrator, 403], [fixture.user, 403]]) {
        assert.equal((await details(fixture.request._id, actor)).status, status);
      }
    });

    await check("malformed identifiers are rejected and unknown requests are not found", async () => {
      assert.equal((await details("not-an-id")).status, 400);
      assert.equal((await details("123")).status, 400);
      const missing = await details(id());
      assert.equal(missing.status, 404);
      assert.equal(missing.data.message, "Mandatory-course removal request not found.");
    });

    await check("a pending request shows its student, course, Advisor, reason, attempts and affected drafts", async () => {
      const fixture = await scenario();
      const response = await details(String(fixture.request._id));
      assert.equal(response.status, 200);
      const { request: shown } = response.data;
      assert.equal(shown.id, String(fixture.request._id));
      assert.equal(shown.status, "PENDING");
      assert.equal(shown.decision, null);
      assert.equal(shown.reasonType, "MAKEUP_ELIGIBILITY");
      assert.equal(shown.reasonTypeLabel, "Makeup eligibility");
      assert.equal(shown.reason, "The second makeup has not been taken yet.");
      assert.equal(shown.submittedAt, "2026-10-12T09:30:00.000Z");
      assert.deepEqual(shown.student, { studentId: fixture.student.studentId, fullName: fixture.user.fullName,
        email: fixture.user.email, studentType: "ADVISING", major: "CS", currentSemester: 6, active: true });
      assert.deepEqual(shown.course, { courseId: String(fixture.failed._id), code: fixture.failed.code,
        name: fixture.failed.name, creditHours: 4 });
      assert.deepEqual(shown.advisor, { fullName: "Mona Sample Advisor", email: "mona.details@guc.edu.eg", inAdvisingSystem: true });
      // Attempts are in time order: earlier term regular, its makeup, then last term.
      assert.deepEqual(shown.attempts.map((attempt) => `${attempt.season} ${attempt.academicYear} ${attempt.attemptType} ${attempt.grade}`), [
        "SPRING 2024/2025 REGULAR F", "SPRING 2024/2025 FIRST_MAKEUP F", "SPRING 2025/2026 REGULAR F",
      ]);
      assert.equal(shown.currentlyMandatory, true);
      // Only unprocessed advising drafts that contain the course.
      assert.deepEqual(shown.affectedDrafts.map((item) => item.scheduleId).sort(),
        [String(fixture.currentDraft._id), String(fixture.nextDraft._id)].sort());
    });

    await check("a request selected from search or filter results opens the same request", async () => {
      const fixture = await scenario();
      await scenario();
      for (const query of [{ search: fixture.student.studentId }, { search: fixture.failed.code }, { status: "PENDING" },
        { advisor: String(advisor._id), search: fixture.student.studentId }]) {
        const listed = await request(`${base}?${new URLSearchParams(query)}`);
        assert.equal(listed.status, 200);
        const selected = listed.data.requests.find((item) => item.id === String(fixture.request._id));
        assert.ok(selected, JSON.stringify(query));
        const opened = await details(selected.id);
        assert.equal(opened.status, 200);
        assert.equal(opened.data.request.id, selected.id);
        assert.equal(opened.data.request.course.code, selected.course.code);
        assert.equal(opened.data.request.student.studentId, selected.student.studentId);
      }
    });

    await check("opening details is read-only", async () => {
      const fixture = await scenario();
      const collections = [MandatoryCourseRemovalRequest, Schedule, AcademicRecord];
      const before = snapshot(await Promise.all(collections.map((Model) => Model.find({}).sort({ _id: 1 }).lean())));
      assert.equal((await details(fixture.request._id)).status, 200);
      assert.deepEqual(snapshot(await Promise.all(collections.map((Model) => Model.find({}).sort({ _id: 1 }).lean()))), before);
    });

    await check("after an approval the details show the decision and the course leaves the drafts", async () => {
      const fixture = await scenario();
      assert.equal((await decide(fixture.request._id, "APPROVED")).status, 200);
      const { request: shown } = (await details(fixture.request._id)).data;
      assert.equal(shown.status, "APPROVED");
      assert.equal(shown.decision.responseNote, "APPROVED after reviewing the transcript.");
      assert.equal(shown.decision.decidedBy, "Sample Coordinator");
      assert.ok(shown.decision.decidedAt);
      assert.equal(shown.currentlyMandatory, false);
      assert.deepEqual(shown.affectedDrafts, []);
      const processed = await Schedule.findById(fixture.processed._id).lean();
      assert.equal(processed.entries.length, 1);
    });

    await check("after a rejection the details show the decision and the course stays mandatory", async () => {
      const fixture = await scenario();
      assert.equal((await decide(fixture.request._id, "REJECTED")).status, 200);
      const { request: shown } = (await details(fixture.request._id)).data;
      assert.equal(shown.status, "REJECTED");
      assert.equal(shown.decision.responseNote, "REJECTED after reviewing the transcript.");
      assert.equal(shown.currentlyMandatory, true);
      assert.equal(shown.affectedDrafts.length, 2);
      assert.equal((await decide(fixture.request._id, "APPROVED")).status, 409);
    });

    await check("requests with missing references still open with what is known", async () => {
      const fixture = await scenario();
      await Course.deleteOne({ _id: fixture.failed._id });
      const missingCourse = await details(fixture.request._id);
      assert.equal(missingCourse.status, 200);
      assert.equal(missingCourse.data.request.course, null);
      assert.deepEqual(missingCourse.data.request.attempts, []);
      assert.deepEqual(missingCourse.data.request.affectedDrafts, []);
      assert.equal(missingCourse.data.request.student.studentId, fixture.student.studentId);

      const orphan = await save(MandatoryCourseRemovalRequest, { student: id(), course: id(), advisor: id(),
        reasonType: "OTHER", reason: "Legacy request with deleted references." });
      const response = await details(orphan._id);
      assert.equal(response.status, 200);
      assert.equal(response.data.request.student, null);
      assert.equal(response.data.request.advisor, null);
      assert.equal(response.data.request.reasonTypeLabel, "Other");
    });

    console.log(`${passed} requirement-68 checks passed (isolated MongoDB).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName &&
          /^devs1_r68_test_[a-f0-9]{20}$/.test(databaseName)) {
        await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
        const remaining = (await Promise.all(Object.values(mongoose.models).map((model) => model.countDocuments({}))))
          .reduce((total, count) => total + count, 0);
        if (remaining) throw new Error(`Isolated test database cleanup incomplete: ${remaining} documents remain.`);
        // The cluster user cannot drop databases; dropping every (now empty)
        // collection removes the temporary database.
        const collections = await mongoose.connection.db.listCollections().toArray();
        for (const { name } of collections) await mongoose.connection.db.dropCollection(name);
        console.log(`Cleaned and dropped ${collections.length} collections in isolated test database: ${databaseName}`);
      }
    } finally {
      await mongoose.disconnect();
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
