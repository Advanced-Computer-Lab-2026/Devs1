#!/usr/bin/env node
// Requirements 64-67: node scripts/tests/testSuiteReq64_67.js
// Runs against a unique, temporary MongoDB database (TEST_MONGODB_URI or the
// configured URI with a different database name), so the partial unique index
// on pending requests is exercised for real. The application database is never
// read, seeded or cleared; the temporary collections are dropped at the end.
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
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");

const id = () => new mongoose.Types.ObjectId();
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  const databaseName = `devs1_r64_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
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
      return save(User, { username: `sample-removal-${nextUser}`, fullName: input.fullName || `Sample User ${nextUser}`,
        email: input.email || `removal.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture", role, ...input });
    };
    const coordinator = await userFixture("COORDINATOR", { fullName: "Sample Coordinator" });
    const administrator = await userFixture("ADMINISTRATOR");
    const advisorUser = await userFixture("ADVISOR", { fullName: "Mona Sample Advisor", email: "mona.advisor@guc.edu.eg" });
    const advisor = await save(Advisor, { user: advisorUser._id });
    const otherAdvisorUser = await userFixture("ADVISOR", { fullName: "Karim Other Advisor", email: "karim.other@guc.edu.eg" });
    const otherAdvisor = await save(Advisor, { user: otherAdvisorUser._id });
    const inactiveAdvisorUser = await userFixture("ADVISOR", { accountStatus: "INACTIVE" });
    await save(Advisor, { user: inactiveAdvisorUser._id });
    const removedUser = await userFixture("ADVISOR");
    await save(Advisor, { user: removedUser._id, advisingSystemStatus: "REMOVED" });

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
    await termFixture("2026/2027", "WINTER", 0);
    const earlierTerm = await termFixture("2024/2025", "WINTER", -730);
    const previousTerm = await termFixture("2025/2026", "SPRING", -200);

    let nextCourse = 640;
    const course = (input = {}) => {
      nextCourse += 1;
      const hours = input.creditHours || 4;
      return save(Course, { code: `CSEN ${nextCourse}`, name: `Sample Course ${nextCourse}`, creditHours: hours,
        lectureHours: hours, courseType: "CORE", faculty: "MET", majors: ["CS"], recommendedSemester: 4,
        offeringSeasons: ["SPRING"], ...input });
    };
    const record = (student, recordedCourse, input = {}) => save(AcademicRecord, { student: student._id,
      course: recordedCourse._id, academicTerm: previousTerm._id, status: "FAILED", grade: "F",
      creditHours: recordedCourse.creditHours, attemptType: "REGULAR", ...input });

    let nextStudent = 64000;
    const studentFixture = async (input = {}, userInput = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT", { fullName: `Student ${nextStudent}`, ...userInput });
      const student = await save(Student, { user: user._id, studentId: `90-${nextStudent}`, faculty: "MET",
        studentType: "ADVISING", major: "CS", currentSemester: 5, gpa: 3, academicStanding: "GOOD_ACADEMIC_STANDING", ...input });
      return { user, student };
    };
    // A student with one course failed in the regular exam (first makeup due).
    const scenario = async (input) => {
      const fixture = await studentFixture(input);
      fixture.course = await course();
      await record(fixture.student, fixture.course);
      return fixture;
    };

    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(express.json());
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, actor, body, method = body === undefined ? "GET" : "POST") => {
      const response = await fetch(`${baseUrl}${url}`, { method,
        headers: { "Content-Type": "application/json", ...(actor ? { Authorization: `Bearer ${token(actor)}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, data: await response.json() };
    };
    const bodyFor = (fixture, input = {}) => ({ courseId: String(fixture.course._id), reasonType: "MAKEUP_ELIGIBILITY",
      reason: "The first makeup exam has not been taken yet.", ...input });
    const submit = (fixture, body = bodyFor(fixture), actor = advisorUser) =>
      request(`/api/advising-students/${fixture.student.studentId}/mandatory-course-removal-requests`, actor, body);
    const list = (query = {}, actor = coordinator) =>
      request(`/api/coordinator/mandatory-course-removal-requests?${new URLSearchParams(query)}`, actor);
    const stored = (fixture) => MandatoryCourseRemovalRequest.find({ student: fixture.student._id }).lean();

    // Requirement 64.
    await check("only active Advisors in the advising system can request a removal", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [coordinator, 403], [administrator, 403],
        [inactiveAdvisorUser, 403], [removedUser, 403], [{ _id: id(), role: "ADVISOR" }, 403]]) {
        assert.equal((await submit(fixture, bodyFor(fixture), actor)).status, status);
      }
      assert.equal((await stored(fixture)).length, 0);
    });

    await check("Joi rejects missing, malformed, unlisted and server-owned fields", async () => {
      const fixture = await scenario();
      const valid = bodyFor(fixture);
      for (const body of [{}, { ...valid, courseId: "bad" }, { ...valid, courseId: undefined }, { ...valid, reasonType: "OTHER" },
        { ...valid, reasonType: "UNKNOWN" }, { ...valid, reasonType: undefined }, { ...valid, reason: "" }, { ...valid, reason: "   " },
        { ...valid, reason: "x".repeat(2001) }, { ...valid, reason: 5 }, { ...valid, status: "APPROVED" },
        { ...valid, advisor: String(otherAdvisor._id) }, { ...valid, student: String(id()) }]) {
        assert.equal((await submit(fixture, body)).status, 400, JSON.stringify(body).slice(0, 80));
      }
      assert.equal((await request("/api/advising-students/bad/mandatory-course-removal-requests", advisorUser, valid)).status, 400);
      assert.equal((await stored(fixture)).length, 0);
    });

    await check("an Advisor's request is stored as pending with server-owned fields and shown as pending work", async () => {
      const fixture = await scenario();
      const response = await submit(fixture, bodyFor(fixture, { reason: "  The first makeup exam has not been taken yet.  " }));
      assert.equal(response.status, 201);
      assert.equal(response.data.message, "Removal request sent to the Coordinator.");
      assert.equal(response.data.request.status, "PENDING");
      assert.equal(response.data.request.course.code, fixture.course.code);
      const [saved] = await stored(fixture);
      assert.equal(String(saved.advisor), String(advisor._id));
      assert.equal(String(saved.course), String(fixture.course._id));
      assert.equal(saved.status, "PENDING");
      assert.equal(saved.reasonType, "MAKEUP_ELIGIBILITY");
      assert.equal(saved.reason, "The first makeup exam has not been taken yet.");
      assert.ok(saved.submittedAt);
      assert.equal(saved.decidedAt, undefined);

      const details = await request(`/api/advising-students/${fixture.student.studentId}`, coordinator);
      assert.equal(details.data.mandatoryCourses.candidates[0].removalPending, true);
      assert.match(details.data.student.workflow.blockingStep, /mandatory-course removal request/);
      assert.equal(details.data.student.pendingRequests.some((item) => item.type === "MANDATORY_REMOVAL" &&
        item.requestId === String(saved._id)), true);
    });

    await check("only a current mandatory course of an active advising student can be requested", async () => {
      const passedSince = await scenario();
      await record(passedSince.student, passedSince.course, { status: "COMPLETED", grade: "C", attemptType: "FIRST_MAKEUP" });
      assert.equal((await submit(passedSince)).status, 409);

      const neverTaken = await studentFixture();
      neverTaken.course = await course();
      assert.equal((await submit(neverTaken)).status, 409);

      const removed = await scenario();
      await save(MandatoryCourseRemovalRequest, { student: removed.student._id, course: removed.course._id, advisor: advisor._id,
        reasonType: "OTHER", reason: "Legacy decision.", status: "APPROVED", responseNote: "Approved.",
        decidedBy: coordinator._id, decidedAt: new Date() });
      assert.equal((await submit(removed)).status, 409);

      const inactiveStudent = await scenario({ enrollmentStatus: "INACTIVE" });
      assert.equal((await submit(inactiveStudent)).status, 409);
      const inactiveAccount = await scenario();
      inactiveAccount.user.accountStatus = "INACTIVE";
      await inactiveAccount.user.save();
      assert.equal((await submit(inactiveAccount)).status, 409);

      const normal = await scenario({ studentType: "NORMAL", studyGroup: "1" });
      assert.equal((await submit(normal)).status, 404);
      const missing = await scenario();
      assert.equal((await request("/api/advising-students/99-99999/mandatory-course-removal-requests",
        advisorUser, bodyFor(missing))).status, 404);

      const orphan = await scenario();
      await record(orphan.student, { _id: id(), creditHours: 4 });
      assert.equal((await submit(orphan)).status, 409);
      for (const fixture of [passedSince, neverTaken, removed, inactiveStudent, inactiveAccount, normal, orphan]) {
        assert.equal((await stored(fixture)).filter((item) => item.status === "PENDING").length, 0);
      }
    });

    await check("one request per course can await a decision, including under concurrent submissions", async () => {
      const fixture = await scenario();
      assert.equal((await submit(fixture)).status, 201);
      const duplicate = await submit(fixture, bodyFor(fixture, { reasonType: "RESTRICTED_PAIR_CONFLICT" }));
      assert.equal(duplicate.status, 409);
      assert.match(duplicate.data.message, /already awaiting a Coordinator decision/);

      const concurrent = await scenario();
      const results = await Promise.all([submit(concurrent), submit(concurrent, bodyFor(concurrent), otherAdvisorUser)]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      assert.equal((await stored(concurrent)).length, 1);

      // A rejection leaves the course mandatory, and a new request may follow.
      const [pending] = await stored(fixture);
      const decision = await request(`/api/coordinator/mandatory-course-removal-requests/${pending._id}/decision`,
        coordinator, { status: "REJECTED", responseNote: "The makeup was already scheduled." }, "PATCH");
      assert.equal(decision.status, 200);
      assert.equal((await submit(fixture, bodyFor(fixture, { reasonType: "RESTRICTED_PAIR_CONFLICT" }))).status, 201);
      assert.deepEqual((await stored(fixture)).map((item) => item.status).sort(), ["PENDING", "REJECTED"]);
    });

    await check("makeup eligibility follows the first- and second-makeup rules", async () => {
      const regular = await scenario();
      assert.equal((await submit(regular)).status, 201);

      const unattended = await studentFixture();
      unattended.course = await course();
      await record(unattended.student, unattended.course, { status: "UNATTENDED", grade: "FA" });
      const unattendedResponse = await submit(unattended);
      assert.equal(unattendedResponse.status, 409);
      assert.match(unattendedResponse.data.message, /no makeup/);

      // A second makeup needs one or two courses still failed after the first.
      for (const [failedCourses, status] of [[1, 201], [2, 201], [3, 409]]) {
        const fixture = await studentFixture();
        const failed = [];
        for (let index = 0; index < failedCourses; index += 1) {
          const failedCourse = await course();
          await record(fixture.student, failedCourse);
          await record(fixture.student, failedCourse, { attemptType: "FIRST_MAKEUP" });
          failed.push(failedCourse);
        }
        // A course passed in the first makeup does not count.
        const recovered = await course();
        await record(fixture.student, recovered);
        await record(fixture.student, recovered, { status: "COMPLETED", grade: "D", attemptType: "FIRST_MAKEUP" });
        fixture.course = failed[0];
        assert.equal((await submit(fixture)).status, status, `${failedCourses} failed after the first makeup`);
      }

      const secondMakeup = await studentFixture();
      secondMakeup.course = await course();
      await record(secondMakeup.student, secondMakeup.course);
      await record(secondMakeup.student, secondMakeup.course, { attemptType: "FIRST_MAKEUP" });
      await record(secondMakeup.student, secondMakeup.course, { attemptType: "SECOND_MAKEUP" });
      assert.equal((await submit(secondMakeup)).status, 409);

      // Only the latest unsuccessful attempt matters: a later regular failure
      // gives a new first makeup after an earlier second makeup.
      const retaken = await studentFixture();
      retaken.course = await course();
      await record(retaken.student, retaken.course, { academicTerm: earlierTerm._id });
      await record(retaken.student, retaken.course, { academicTerm: earlierTerm._id, attemptType: "FIRST_MAKEUP" });
      await record(retaken.student, retaken.course, { academicTerm: earlierTerm._id, attemptType: "SECOND_MAKEUP" });
      await record(retaken.student, retaken.course);
      assert.equal((await submit(retaken)).status, 201);
    });

    await check("deferral requires more than 157 completed credit hours", async () => {
      for (const [completed, status] of [[157, 409], [158, 201]]) {
        const fixture = await scenario();
        let remaining = completed;
        while (remaining > 0) {
          const hours = Math.min(remaining, 20);
          const passedCourse = await course({ creditHours: hours });
          await record(fixture.student, passedCourse, { status: "COMPLETED", grade: "B" });
          remaining -= hours;
        }
        // A course passed twice is counted once.
        const repeated = await course({ creditHours: 20 });
        await record(fixture.student, repeated, { status: "FAILED", grade: "F", academicTerm: earlierTerm._id });
        const response = await submit(fixture, bodyFor(fixture, { reasonType: "DEFERRAL_OVER_157_HOURS" }));
        assert.equal(response.status, status, `${completed} completed hours`);
        if (status === 409) assert.match(response.data.message, /completed 157/);
      }
    });

    await check("restricted pairs apply only to CS, Math and Physics courses", async () => {
      for (const [code, status] of [["CSEN 990", 201], ["CSIS 990", 201], ["MATH 990", 201], ["PHYS 990", 201],
        ["PHYSP 990", 201], ["DMET 990", 409], ["ELCT 990", 409]]) {
        const fixture = await studentFixture();
        fixture.course = await course({ code });
        await record(fixture.student, fixture.course);
        const response = await submit(fixture, bodyFor(fixture, { reasonType: "RESTRICTED_PAIR_CONFLICT" }));
        assert.equal(response.status, status, code);
      }
    });

    await check("Mongoose enforces request fields and allows only one pending request per course", async () => {
      const fixture = await scenario();
      await assert.rejects(save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: fixture.course._id,
        advisor: advisor._id, reasonType: "UNLISTED", reason: "Invalid type." }), /reasonType/);
      await assert.rejects(save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: fixture.course._id,
        advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY" }), /reason/);
      await save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: fixture.course._id,
        advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "First pending request." });
      await assert.rejects(save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: fixture.course._id,
        advisor: otherAdvisor._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "Second pending request." }), { code: 11000 });
    });

    // Requirements 65-67: a known set of requests for the list.
    await MandatoryCourseRemovalRequest.deleteMany({});
    const listed = [];
    const listFixture = async ({ studentInput, userInput, code, advisorId, status, submittedAt }) => {
      const fixture = await studentFixture(studentInput, userInput);
      const listedCourse = await course({ code });
      const decided = status === "PENDING" ? {} :
        { responseNote: `${status.toLowerCase()} after review`, decidedBy: coordinator._id, decidedAt: new Date(submittedAt.getTime() + day) };
      const saved = await save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: listedCourse._id,
        advisor: advisorId, reasonType: status === "APPROVED" ? "OTHER" : "MAKEUP_ELIGIBILITY",
        reason: `Reason for ${code}`, status, submittedAt, ...decided });
      listed.push({ id: String(saved._id), studentId: fixture.student.studentId, code, advisorId: String(advisorId), status, submittedAt });
    };
    await listFixture({ code: "MATH 401", advisorId: advisor._id, status: "PENDING", submittedAt: new Date("2026-10-01T10:00:00Z") });
    await listFixture({ code: "ELCT 401", advisorId: advisor._id, status: "APPROVED", submittedAt: new Date("2026-10-05T10:00:00Z") });
    await listFixture({ code: "CSEN 701", advisorId: otherAdvisor._id, status: "REJECTED", submittedAt: new Date("2026-10-10T23:30:00Z") });
    await listFixture({ code: "PHYS 202", advisorId: otherAdvisor._id, status: "PENDING", submittedAt: new Date("2026-10-15T08:00:00Z") });
    const removedAdvisor = await Advisor.findOne({ user: removedUser._id });
    await listFixture({ code: "CSEN 502", advisorId: removedAdvisor._id, status: "PENDING", submittedAt: new Date("2026-10-16T08:00:00Z") });
    const codesOf = (response) => response.data.requests.map((item) => item.course.code);

    await check("only Coordinators can view the removal request list", async () => {
      const student = await studentFixture();
      for (const [actor, status] of [[null, 401], [advisorUser, 403], [administrator, 403], [student.user, 403]]) {
        assert.equal((await list({}, actor)).status, status);
      }
    });

    await check("the list shows every request newest first with its student, course, Advisor, reason and decision", async () => {
      const response = await list();
      assert.equal(response.status, 200);
      assert.equal(response.data.total, 5);
      assert.equal(response.data.count, 5);
      assert.deepEqual(codesOf(response), ["CSEN 502", "PHYS 202", "CSEN 701", "ELCT 401", "MATH 401"]);
      const approved = response.data.requests.find((item) => item.course.code === "ELCT 401");
      assert.equal(approved.student.studentId, listed[1].studentId);
      assert.equal(approved.advisor.fullName, "Mona Sample Advisor");
      assert.equal(approved.advisor.email, "mona.advisor@guc.edu.eg");
      assert.equal(approved.reasonType, "OTHER");
      assert.equal(approved.reasonTypeLabel, "Other");
      assert.equal(approved.reason, "Reason for ELCT 401");
      assert.equal(approved.status, "APPROVED");
      assert.equal(approved.responseNote, "approved after review");
      assert.equal(approved.decidedBy, "Sample Coordinator");
      // The Advisor filter offers every active Advisor and anyone who submitted.
      const advisorIds = response.data.filterOptions.advisors.map((item) => item.id);
      for (const expected of [advisor._id, otherAdvisor._id, removedAdvisor._id]) assert.ok(advisorIds.includes(String(expected)));
    });

    await check("search matches student ID, course code, Advisor name or GUC email", async () => {
      assert.deepEqual(codesOf(await list({ search: listed[0].studentId })), ["MATH 401"]);
      assert.deepEqual(codesOf(await list({ search: listed[0].studentId.slice(0, 6) })).length, 5);
      assert.deepEqual(codesOf(await list({ search: "elct 401" })), ["ELCT 401"]);
      assert.deepEqual(codesOf(await list({ search: "ELCT401" })), ["ELCT 401"]);
      assert.deepEqual(codesOf(await list({ search: "CSEN" })), ["CSEN 502", "CSEN 701"]);
      assert.deepEqual(codesOf(await list({ search: "karim" })), ["PHYS 202", "CSEN 701"]);
      assert.deepEqual(codesOf(await list({ search: "MONA.ADVISOR@guc" })), ["ELCT 401", "MATH 401"]);
      assert.deepEqual(codesOf(await list({ search: "  " })).length, 5);
      for (const search of ["no such thing", "(", ".*", "[a-"]) {
        const response = await list({ search });
        assert.equal(response.status, 200, search);
        assert.equal(response.data.requests.length, 0, search);
      }
    });

    await check("filters narrow by Advisor, status and submission date, and combine with search", async () => {
      assert.deepEqual(codesOf(await list({ advisor: String(otherAdvisor._id) })), ["PHYS 202", "CSEN 701"]);
      assert.deepEqual(codesOf(await list({ status: "PENDING" })), ["CSEN 502", "PHYS 202", "MATH 401"]);
      assert.deepEqual(codesOf(await list({ status: "approved" })), ["ELCT 401"]);
      assert.deepEqual(codesOf(await list({ status: "REJECTED" })), ["CSEN 701"]);
      assert.deepEqual(codesOf(await list({ submittedFrom: "2026-10-05T00:00:00.000Z", submittedTo: "2026-10-10T23:59:59.999Z" })),
        ["CSEN 701", "ELCT 401"]);
      assert.deepEqual(codesOf(await list({ submittedFrom: "2026-10-15T08:00:00.000Z" })), ["CSEN 502", "PHYS 202"]);
      assert.deepEqual(codesOf(await list({ submittedTo: "2026-10-01T10:00:00.000Z" })), ["MATH 401"]);
      assert.deepEqual(codesOf(await list({ status: "PENDING", advisor: String(advisor._id) })), ["MATH 401"]);
      assert.deepEqual(codesOf(await list({ search: "CSEN", status: "PENDING" })), ["CSEN 502"]);
      assert.deepEqual(codesOf(await list({ advisor: String(id()) })), []);
    });

    await check("Joi rejects invalid list filters", async () => {
      for (const query of [{ status: "OPEN" }, { advisor: "bad" }, { submittedFrom: "yesterday" },
        { submittedFrom: "2026-10-10T00:00:00.000Z", submittedTo: "2026-10-01T00:00:00.000Z" },
        { search: "x".repeat(101) }, { unexpected: "1" }]) {
        assert.equal((await list(query)).status, 400, JSON.stringify(query));
      }
    });

    console.log(`${passed} requirement 64-67 checks passed (isolated MongoDB).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName &&
          /^devs1_r64_test_[a-f0-9]{20}$/.test(databaseName)) {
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
