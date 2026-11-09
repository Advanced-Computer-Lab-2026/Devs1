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
const { validateRemovalDecisionBody, validateRemovalRequestParams } = require("../../src/validators/coordinatorValidator");
const { decideMandatoryCourseRemoval } = require("../../src/services/mandatoryCourseRemovalService");
const { installControlledModels, connectOwnedDatabase, initializeOwnedDatabase, cleanupOwnedDatabase } = require("./req69TestDatabase");

const id = () => new mongoose.Types.ObjectId();
const snapshot = (value) => JSON.parse(JSON.stringify(value));
const settleAll = async (operations) => {
  const results = await Promise.allSettled(operations);
  const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
  if (errors.length) throw new AggregateError(errors, "Concurrent test operations failed after all operations settled.");
  return results.map((result) => result.value);
};
const timedFetch = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(45000) });
const bounded = async (operation, label, milliseconds = 30000) => {
  let timeout;
  try { return await Promise.race([operation, new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error(`${label} exceeded ${milliseconds} ms.`)), milliseconds);
  })]); } finally { clearTimeout(timeout); }
};
const closeServer = async (server) => {
  if (!server) return;
  const closing = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  server.closeIdleConnections();
  try { await bounded(closing, "Test API shutdown", 10000); }
  finally { server.closeAllConnections(); }
};
const validate = (middleware, source, input) => {
  let accepted = false;
  let status;
  let body;
  const req = { [source]: input };
  middleware(req, { status(code) { status = code; return this; }, json(data) { body = data; } }, () => { accepted = true; });
  return { accepted, status, body, value: req[source] };
};
const invalidStatuses = [undefined, null, "", " ", "PENDING", "approved", "REJECTED\n", "APPROVED ", 0, 1, true, false,
  [], ["APPROVED"], {}, { $ne: "PENDING" }, "A".repeat(5000)];
const invalidNotes = [undefined, null, "", " ", "\n\t\r", 0, 1, true, false, [], ["note"], {}, { $gt: "" }, "x".repeat(2001)];
const ownedDecisionFields = ["_id", "student", "course", "advisor", "decidedBy", "decidedAt", "submittedAt",
  "createdAt", "updatedAt", "reason", "reasonType", "updatedSchedules", "academicTerm", "$set", "constructor"];
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  const integration = process.argv.includes("--integration");
  const databaseName = `devs1_req69_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  let restore;
  let server;
  let ownership;
  let failure;
  const originalSecret = process.env.JWT_SECRET;
  try {
    if (integration) {
      const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
      assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
      ownership = await connectOwnedDatabase(uri, databaseName);
      await initializeOwnedDatabase(ownership);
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
      const userNumber = ++nextUser;
      return save(User, {
        username: `sample-user-${userNumber}`,
        fullName: `Sample User ${userNumber}`,
        email: `sample.user.${userNumber}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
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
    const scenario = async ({ schedule = true, request = {}, studentInput = {}, userInput = {}, draftInput = {} } = {}) => {
      // Reserve the identifier before the first await. Concurrent callers must
      // not read a later caller's shared counter after persisting their User.
      const studentNumber = ++nextStudent;
      const user = await userFixture("STUDENT", userInput);
      const student = await save(Student, {
        user: user._id, studentId: `90-${studentNumber}`, studentType: "ADVISING", major: "CS",
        currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", ...studentInput,
      });
      await save(AcademicRecord, {
        student: student._id, course: removedCourse._id, academicTerm: previousTerm._id,
        status: "FAILED", grade: "F", creditHours: removedCourse.creditHours,
      });
      const removal = request === false ? null : await save(MandatoryCourseRemovalRequest, {
        student: student._id, advisor: advisor._id, course: removedCourse._id,
        reasonType: "MAKEUP_ELIGIBILITY", reason: "First makeup eligibility needs review.", ...request,
      });
      const draft = schedule ? await scheduleFixture(student, currentTerm, draftInput) : null;
      return { user, student, removal, draft };
    };
    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(require("cors")());
    app.use(express.json({ limit: "5mb" }));
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, user, body, options = {}) => {
      const response = await timedFetch(`${baseUrl}${url}`, {
        method: body === undefined ? "GET" : "PATCH",
        headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${token(user)}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...options,
      });
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { text }; }
      return { status: response.status, data };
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
    const passedCourse = await save(Course, { code: "TEST 103", name: "Completed Foundation", courseType: "CORE",
      majors: ["CS"], creditHours: 8, lectureHours: 8, recommendedSemester: 1, offeringSeasons: ["WINTER"] });
    const addScenario = async (options = {}) => {
      const fixture = await scenario({ ...options, draftInput: { entries: [], registeredCreditHours: 0, ...options.draftInput } });
      await save(AcademicRecord, { student: fixture.student._id, course: passedCourse._id, academicTerm: previousTerm._id,
        status: "COMPLETED", grade: "A+", creditHours: passedCourse.creditHours });
      return fixture;
    };
    const addMandatory = (fixture, version = 2) => request(
      `/api/advising-students/${fixture.student.studentId}/draft-schedule/mandatory-courses`, coordinator,
      { academicTerm: String(currentTerm._id), courseOffering: String(offerings.get(`${currentTerm._id}:${removedCourse._id}`)._id), version },
      { method: "POST" });

    await check("Joi rejects hostile decision bodies, invalid types, whitespace and server-owned fields", async () => {
      for (const status of invalidStatuses) {
        assert.equal(validate(validateRemovalDecisionBody, "body", { status, responseNote: "Valid note" }).status, 400,
          `Unexpected status: ${JSON.stringify(status)}`);
      }
      for (const responseNote of invalidNotes) {
        assert.equal(validate(validateRemovalDecisionBody, "body", { status: "APPROVED", responseNote }).status, 400,
          `Unexpected responseNote: ${JSON.stringify(responseNote)}`);
      }
      for (const body of [undefined, null, false, true, 0, 1, "text", [], ["APPROVED"]]) {
        assert.equal(validate(validateRemovalDecisionBody, "body", body).status, 400);
      }
      for (const field of ownedDecisionFields) {
        const body = JSON.parse(`{"status":"APPROVED","responseNote":"Valid","${field}":{"$ne":null}}`);
        assert.equal(validate(validateRemovalDecisionBody, "body", body).status, 400, field);
      }
      const valid = validate(validateRemovalDecisionBody, "body", { status: "REJECTED", responseNote: "  No.\n  " });
      assert.equal(valid.accepted, true);
      assert.equal(valid.value.responseNote, "No.");
      // Joi deliberately skips __proto__. Verify that its own-key handling
      // cannot mutate Object.prototype or survive as an application field.
      const prototypeProbe = validate(validateRemovalDecisionBody, "body",
        JSON.parse('{"status":"APPROVED","responseNote":"Valid","__proto__":{"req69Polluted":true}}'));
      assert.equal(prototypeProbe.accepted, true);
      assert.equal(Object.prototype.req69Polluted, undefined);
      assert.equal(prototypeProbe.value.req69Polluted, undefined);
    });
    await check("Joi validates ObjectIds strictly while accepting uppercase identifiers", async () => {
      for (const requestId of [undefined, null, true, 1, [], {}, "", " ", "a".repeat(23), "a".repeat(25),
        "g".repeat(24), "0".repeat(12), "a".repeat(24) + "\n", "a".repeat(24) + " ", " a".repeat(12),
        "Ａ".repeat(24), { $ne: null }]) {
        assert.equal(validate(validateRemovalRequestParams, "params", { requestId }).status, 400);
      }
      assert.equal(validate(validateRemovalRequestParams, "params", { requestId: String(id()).toUpperCase() }).accepted, true);
    });
    await check("service independently rejects invalid actor, identifier and decision before a transaction", async () => {
      for (const viewer of [undefined, {}, { role: "ADVISOR" }, { role: "STUDENT" }, { role: "ADMINISTRATOR" }]) {
        await assert.rejects(decideMandatoryCourseRemoval(viewer, String(id()), { status: "APPROVED", responseNote: "Yes" }),
          (error) => error.statusCode === 403);
      }
      const viewer = { id: String(coordinator._id), role: "COORDINATOR" };
      for (const requestId of [null, undefined, 1, [], {}, "", "invalid", "a".repeat(24) + "\n"]) {
        await assert.rejects(decideMandatoryCourseRemoval(viewer, requestId, { status: "APPROVED", responseNote: "Yes" }),
          (error) => error.statusCode === 400);
      }
      for (const input of [undefined, null, {}, { status: "PENDING", responseNote: "Yes" },
        ...invalidNotes.map((responseNote) => ({ status: "APPROVED", responseNote }))]) {
        await assert.rejects(decideMandatoryCourseRemoval(viewer, String(id()), input), (error) => error.statusCode === 400);
      }
    });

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
    await check("actual routes reject the full adversarial decision corpus without changing persisted state", async () => {
      const fixture = await scenario();
      const before = snapshot(await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean());
      const draftBefore = snapshot(await readDraft(fixture.draft));
      for (const status of invalidStatuses) assert.equal((await decide(fixture.removal, { status, responseNote: "Valid" })).status, 400);
      for (const responseNote of invalidNotes) assert.equal((await decide(fixture.removal, { status: "REJECTED", responseNote })).status, 400);
      for (const field of ownedDecisionFields) {
        const body = JSON.parse(`{"status":"APPROVED","responseNote":"Valid","${field}":{"$ne":null}}`);
        assert.equal((await decide(fixture.removal, body)).status, 400, field);
      }
      for (const requestId of ["invalid", "a".repeat(23), "g".repeat(24), "a".repeat(25), "000000000000"]) {
        assert.equal((await decide({ _id: requestId })).status, 400);
      }
      assert.deepEqual(snapshot(await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean()), before);
      assert.deepEqual(snapshot(await readDraft(fixture.draft)), draftBefore);
    });
    await check("malformed, expired, tampered and unknown-account tokens cannot decide a request", async () => {
      const fixture = await scenario();
      const url = `/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}/decision`;
      const body = { status: "APPROVED", responseNote: "Valid" };
      const expired = jwt.sign({ id: String(coordinator._id), role: "COORDINATOR" }, process.env.JWT_SECRET, { expiresIn: -1 });
      const otherSecret = jwt.sign({ id: String(coordinator._id), role: "COORDINATOR" }, "different-test-secret");
      for (const header of ["Bearer", "Basic value", "bearer value", "Bearer invalid", `Bearer ${expired}`, `Bearer ${otherSecret}`]) {
        assert.equal((await request(url, null, body, { headers: { "Content-Type": "application/json", Authorization: header } })).status, 401);
      }
      assert.equal((await decide(fixture.removal, body, { _id: id(), role: "COORDINATOR" })).status, 403);
      const revoked = await userFixture("COORDINATOR");
      const revokedToken = token(revoked);
      revoked.role = "ADVISOR";
      await revoked.save();
      assert.equal((await request(url, null, body, { headers: { "Content-Type": "application/json", Authorization: `Bearer ${revokedToken}` } })).status, 403);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
    });
    await check("production JSON parser rejects malformed and oversized transport bodies", async () => {
      const fixture = await scenario();
      const url = `/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}/decision`;
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token(coordinator)}` };
      for (const body of ["{", "null", "true", "1", '"text"', "[]", ""]) {
        assert.equal((await request(url, null, {}, { body, headers })).status, 400);
      }
      const medium = JSON.stringify({ status: "APPROVED", responseNote: "Valid", padding: "x".repeat(110000) });
      const mediumResponse = await request(url, null, {}, { body: medium, headers });
      assert.equal(mediumResponse.status, 400);
      assert.ok(mediumResponse.data.errors.some((error) => error.field === "padding"));
      assert.equal((await request(url, null, {}, { body: " ".repeat(5 * 1024 * 1024 + 1024), headers })).status, 413);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
    });
    await check("invalid student, course and Advisor references reject the decision", async () => {
      for (const field of ["student", "course", "advisor"]) {
        const fixture = await scenario({ request: { [field]: id() } });
        assert.equal((await decide(fixture.removal)).status, 409);
        assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
      }
    });
    await check("invalid linked accounts and a normal student cannot be used for a historical removal", async () => {
      const orphanAdvisor = await save(Advisor, { user: id() });
      for (const input of [
        { studentInput: { user: id() } },
        { studentInput: { user: advisorUser._id } },
        { studentInput: { studentType: "NORMAL", studyGroup: "1" } },
        { request: { advisor: orphanAdvisor._id } },
      ]) {
        const fixture = await scenario(input);
        const before = snapshot(await readDraft(fixture.draft));
        assert.equal((await decide(fixture.removal)).status, 409);
        assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
        assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
      }
    });
    await check("historical requests remain decidable after enrollment, student account or Advisor membership changes", async () => {
      const formerAdvisorUser = await userFixture("ADVISOR", { accountStatus: "INACTIVE" });
      const formerAdvisor = await save(Advisor, { user: formerAdvisorUser._id, advisingSystemStatus: "REMOVED", removedAt: new Date() });
      for (const input of [
        { studentInput: { enrollmentStatus: "INACTIVE" } },
        { userInput: { accountStatus: "INACTIVE" } },
        { request: { advisor: formerAdvisor._id } },
        { studentInput: { major: "DMET" } },
      ]) {
        const fixture = await scenario(input);
        assert.equal((await decide(fixture.removal, { status: "REJECTED", responseNote: "Historical request reviewed." })).status, 200);
        assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "REJECTED");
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
    await check("one-character, 2000-character, Unicode and literal markup notes are persisted exactly after trimming", async () => {
      for (const [status, responseNote] of [["APPROVED", "x"], ["REJECTED", "x".repeat(2000)],
        ["APPROVED", "🙂".repeat(1000)], ["REJECTED", '  <img src=x onerror="window.alert(1)">\n العربية & Ω  ']]) {
        const fixture = await scenario();
        const result = await decide({ _id: String(fixture.removal._id).toUpperCase() }, { status, responseNote });
        assert.equal(result.status, 200);
        assert.equal(result.data.decision.responseNote, responseNote.trim());
        const saved = await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean();
        assert.equal(saved.responseNote, responseNote.trim());
        assert.equal(String(saved.decidedBy), String(coordinator._id));
        const decided = snapshot(saved);
        for (const newStatus of ["APPROVED", "REJECTED"]) {
          assert.equal((await decide(fixture.removal, { status: newStatus, responseNote: "Overwrite attempt." }, otherCoordinator)).status, 409);
        }
        assert.deepEqual(snapshot(await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean()), decided);
      }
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
      const offeringAfter = snapshot(await CourseOffering.find().lean());
      // Releasing draft reservations may touch updatedAt even when capacity
      // was already zero. Every business field and processed seat is preserved.
      const businessFields = rows => rows.map(({ updatedAt: _updatedAt, ...row }) => row);
      assert.deepEqual(businessFields(offeringAfter), businessFields(offeringBefore));
      for (const offering of offeringAfter) {
        const before = offeringBefore.find(row => row._id === offering._id);
        assert.ok(new Date(offering.updatedAt) >= new Date(before.updatedAt));
      }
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
    await check("approval updates every unprocessed advising status and preserves processed schedules exactly", async () => {
      for (const status of Schedule.schema.path("status").enumValues) {
        const fixture = await scenario({ draftInput: { status,
          readyForStudentReviewAt: new Date(), ...(status === "PROCESSED" ? { processedAt: new Date() } : {}) } });
        const before = snapshot(await readDraft(fixture.draft));
        const result = await decide(fixture.removal);
        assert.equal(result.status, 200, status);
        const saved = await readDraft(fixture.draft);
        if (status === "PROCESSED") {
          assert.equal(result.data.decision.updatedSchedules, 0);
          assert.deepEqual(snapshot(saved), before);
        } else {
          assert.equal(result.data.decision.updatedSchedules, 1, status);
          assert.equal(saved.status, "DRAFT", status);
          assert.equal(saved.readyForStudentReviewAt, undefined, status);
          assert.equal(saved.registeredCreditHours, 2, status);
          assert.equal(saved.version, 3, status);
          assert.deepEqual(saved.entries.map((entry) => String(entry.course)), [String(keptCourse._id)], status);
        }
      }
    });
    await check("approval leaves empty drafts and drafts without the requested course unchanged", async () => {
      for (const entries of [[], [{ course: keptCourse._id,
        courseOffering: offerings.get(`${currentTerm._id}:${keptCourse._id}`)._id, creditHours: 2, lectureGroupNumber: 1 }]]) {
        const fixture = await scenario({ draftInput: { entries, registeredCreditHours: entries.length * 2 } });
        const before = snapshot(await readDraft(fixture.draft));
        const result = await decide(fixture.removal);
        assert.equal(result.status, 200);
        assert.equal(result.data.decision.updatedSchedules, 0);
        assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
        const detail = await details(fixture);
        assert.equal(detail.data.mandatoryCourses.candidates.length, 0);
        assert.equal(detail.data.mandatoryCourses.removedByApproval[0].courseId, String(removedCourse._id));
      }
    });
    await check("rejection preserves every draft status and does not increment versions", async () => {
      for (const status of Schedule.schema.path("status").enumValues) {
        const fixture = await scenario({ draftInput: { status } });
        const before = snapshot(await readDraft(fixture.draft));
        const result = await decide(fixture.removal, { status: "REJECTED", responseNote: "Keep this course mandatory." });
        assert.equal(result.status, 200, status);
        assert.equal(result.data.decision.updatedSchedules, 0, status);
        assert.deepEqual(snapshot(await readDraft(fixture.draft)), before, status);
      }
    });
    await check("approval preserves all unrelated student, transcript, catalogue, offering and template records", async () => {
      const fixture = await scenario();
      const unrelated = await scenario();
      const affectedOfferingIds = new Set(fixture.draft.entries
        .filter(entry => String(entry.course) === String(removedCourse._id))
        .map(entry => String(entry.courseOffering)));
      const models = [Student, User, Advisor, AcademicRecord, AcademicTerm, Course, CourseOffering, StandardScheduleTemplate];
      const before = await settleAll(models.map(async (Model) => snapshot(await Model.find().sort({ _id: 1 }).lean())));
      const unrelatedBefore = snapshot(await readDraft(unrelated.draft));
      assert.equal((await decide(fixture.removal)).status, 200);
      for (const [index, Model] of models.entries()) {
        const after = snapshot(await Model.find().sort({ _id: 1 }).lean());
        if (Model === Student) {
          const targetBefore = before[index].find((student) => student._id === String(fixture.student._id));
          const targetAfter = after.find((student) => student._id === String(fixture.student._id));
          assert.equal(targetAfter.__v, (targetBefore.__v || 0) + 1, "Approval advances only the internal student serialization token.");
          for (const student of [...before[index], ...after]) delete student.__v;
        }
        if (Model === CourseOffering) {
          for (const row of after) {
            if (!affectedOfferingIds.has(row._id)) continue;
            const original = before[index].find(item => item._id === row._id);
            assert.ok(new Date(row.updatedAt) >= new Date(original.updatedAt));
            delete row.updatedAt;
            delete original.updatedAt;
          }
        }
        assert.deepEqual(after, before[index], Model.modelName);
      }
      assert.deepEqual(snapshot(await readDraft(unrelated.draft)), unrelatedBefore);
      assert.equal((await MandatoryCourseRemovalRequest.findById(unrelated.removal._id)).status, "PENDING");
    });
    await check("concurrent decisions allow one result and preserve its audit record", async () => {
      const fixture = await scenario();
      const responses = await settleAll([
        decide(fixture.removal),
        decide(fixture.removal, { status: "REJECTED", responseNote: "Alternative decision." }, otherCoordinator),
      ]);
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
      const winner = responses.find((response) => response.status === 200).data.decision;
      const saved = await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean();
      assert.equal(saved.status, winner.status);
      assert.equal(saved.responseNote, winner.responseNote);
    });
    await check("32 simultaneous mixed decisions commit one immutable winner and one consistent draft", async () => {
      const fixture = await scenario();
      const responses = await settleAll(Array.from({ length: 32 }, (_, index) => decide(fixture.removal, {
        status: index % 2 ? "REJECTED" : "APPROVED", responseNote: `Coordinator decision ${index}.`,
      }, index % 2 ? otherCoordinator : coordinator)));
      assert.equal(responses.filter((response) => response.status === 200).length, 1);
      assert.equal(responses.filter((response) => response.status === 409).length, 31);
      const winner = responses.find((response) => response.status === 200).data.decision;
      const saved = await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean();
      assert.equal(saved.status, winner.status);
      assert.equal(saved.responseNote, winner.responseNote);
      assert.equal(String(saved.decidedBy), String(winner.status === "REJECTED" ? otherCoordinator._id : coordinator._id));
      const draft = await readDraft(fixture.draft);
      assert.equal(draft.entries.length, winner.status === "APPROVED" ? 1 : 2);
      assert.equal(draft.registeredCreditHours, winner.status === "APPROVED" ? 2 : 4);
      assert.equal(draft.version, winner.status === "APPROVED" ? 3 : 2);
    });
    await check("concurrent approvals for different courses on the same student preserve both removals", async () => {
      const fixture = await scenario();
      await save(AcademicRecord, { student: fixture.student._id, course: keptCourse._id, academicTerm: previousTerm._id,
        status: "FAILED", grade: "F", creditHours: keptCourse.creditHours });
      const second = await save(MandatoryCourseRemovalRequest, { student: fixture.student._id,
        advisor: advisor._id, course: keptCourse._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "Second failed course." });
      const results = await settleAll([decide(fixture.removal), decide(second, undefined, otherCoordinator)]);
      assert.deepEqual(results.map((result) => result.status), [200, 200]);
      const draft = await readDraft(fixture.draft);
      assert.deepEqual(draft.entries, []);
      assert.equal(draft.registeredCreditHours, 0);
      assert.equal(draft.version, 4);
      const detail = await details(fixture);
      assert.equal(detail.data.mandatoryCourses.candidates.length, 0);
      assert.equal(detail.data.mandatoryCourses.removedByApproval.length, 2);
    });
    await check("independent students can be approved concurrently without cross-student writes", async () => {
      const fixtures = [];
      for (let index = 0; index < 8; index += 1) fixtures.push(await scenario());
      const results = await settleAll(fixtures.map((fixture) => decide(fixture.removal)));
      assert.ok(results.every((result) => result.status === 200));
      for (const fixture of fixtures) {
        const saved = await readDraft(fixture.draft);
        assert.equal(String(saved.student), String(fixture.student._id));
        assert.equal(saved.version, 3);
        assert.equal(saved.registeredCreditHours, 2);
        assert.deepEqual(saved.entries.map((entry) => String(entry.course)), [String(keptCourse._id)]);
      }
    });
    await check("a decision is immediately reflected in the existing request detail, filters and student detail APIs", async () => {
      for (const status of ["APPROVED", "REJECTED"]) {
        const fixture = await scenario();
        const note = `${status} with an audited response.`;
        assert.equal((await decide(fixture.removal, { status, responseNote: note })).status, 200);
        const detail = await request(`/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}`, coordinator);
        assert.equal(detail.status, 200);
        assert.equal(detail.data.request.status, status);
        assert.equal(detail.data.request.decision.responseNote, note);
        assert.equal(detail.data.request.currentlyMandatory, status === "REJECTED");
        assert.equal(detail.data.request.affectedDrafts.length, status === "REJECTED" ? 1 : 0);
        const list = await request(`/api/coordinator/mandatory-course-removal-requests?search=${fixture.student.studentId}&status=${status}`, coordinator);
        assert.equal(list.status, 200);
        assert.equal(list.data.count, 1);
        assert.equal(list.data.requests[0].id, String(fixture.removal._id));
        assert.equal(list.data.requests[0].responseNote, note);
        assert.equal((await request(`/api/coordinator/mandatory-course-removal-requests?search=${fixture.student.studentId}&status=PENDING`, coordinator)).data.count, 0);
        const studentDetail = await details(fixture);
        assert.equal(studentDetail.data.student.pendingRequests.length, 0);
        assert.equal(JSON.stringify(detail.data).includes("passwordHash"), false);
        assert.equal(JSON.stringify(list.data).includes("passwordHash"), false);
      }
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
    await check("an exception after writing the decision still rolls back all writes and permits retry", async () => {
      const fixture = await scenario();
      const before = snapshot(await readDraft(fixture.draft));
      const studentBefore = snapshot(await Student.findById(fixture.student._id).lean());
      const originalSave = MandatoryCourseRemovalRequest.prototype.save;
      const originalError = console.error;
      try {
        MandatoryCourseRemovalRequest.prototype.save = async function (options) {
          const saved = await originalSave.call(this, options);
          if (String(this._id) === String(fixture.removal._id)) throw new Error("Private error after the decision write.");
          return saved;
        };
        console.error = () => {};
        const result = await decide(fixture.removal);
        assert.equal(result.status, 500);
        assert.deepEqual(result.data, { message: "Unable to save the removal decision." });
      } finally {
        MandatoryCourseRemovalRequest.prototype.save = originalSave;
        console.error = originalError;
      }
      assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
      assert.deepEqual(snapshot(await Student.findById(fixture.student._id).lean()), studentBefore);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
      assert.equal((await decide(fixture.removal)).status, 200);
    });
    await check("failure acquiring the student serialization lock cannot mutate a draft or decision", async () => {
      const fixture = await scenario();
      const before = snapshot(await readDraft(fixture.draft));
      const studentBefore = snapshot(await Student.findById(fixture.student._id).lean());
      const originalUpdate = Student.updateOne;
      const originalError = console.error;
      let attempted = false;
      try {
        Student.updateOne = function (filter, ...args) {
          if (String(filter._id) === String(fixture.student._id)) {
            attempted = true;
            throw new Error("Private connection information must not be exposed.");
          }
          return originalUpdate.call(this, filter, ...args);
        };
        console.error = () => {};
        const result = await decide(fixture.removal);
        assert.equal(result.status, 500);
        assert.deepEqual(result.data, { message: "Unable to save the removal decision." });
        assert.equal(attempted, true);
      } finally { Student.updateOne = originalUpdate; console.error = originalError; }
      assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
      assert.deepEqual(snapshot(await Student.findById(fixture.student._id).lean()), studentBefore);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
    });
    await check("session setup failures return a generic error before any write", async () => {
      const fixture = await scenario();
      const before = snapshot(await readDraft(fixture.draft));
      const original = mongoose.startSession;
      const originalError = console.error;
      try {
        mongoose.startSession = async () => { throw new Error("Secret session setup failure."); };
        console.error = () => {};
        const result = await decide(fixture.removal);
        assert.equal(result.status, 500);
        assert.deepEqual(result.data, { message: "Unable to save the removal decision." });
      } finally { mongoose.startSession = original; console.error = originalError; }
      assert.deepEqual(snapshot(await readDraft(fixture.draft)), before);
      assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING");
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

    await check("mandatory addition and removal approval preserve their business rules in both sequential orders", async () => {
      const approvedFirst = await addScenario();
      assert.equal((await decide(approvedFirst.removal)).status, 200);
      assert.equal((await addMandatory(approvedFirst)).status, 409);
      assert.deepEqual((await readDraft(approvedFirst.draft)).entries, []);
      const addedFirst = await addScenario();
      const addition = await addMandatory(addedFirst);
      assert.equal(addition.status, 201, JSON.stringify(addition.data));
      assert.equal((await decide(addedFirst.removal)).status, 200);
      const saved = await readDraft(addedFirst.draft);
      assert.deepEqual(saved.entries, []);
      assert.equal(saved.version, 4);
      const rejected = await addScenario();
      assert.equal((await decide(rejected.removal, { status: "REJECTED", responseNote: "The course remains mandatory." })).status, 200);
      assert.equal((await addMandatory(rejected)).status, 201);
      assert.equal((await readDraft(rejected.draft)).entries[0].isMandatory, true);
    });
    await check("mandatory-add lock and final removal-recheck failures roll back the student token and draft", async () => {
      for (const stage of ["lock", "recheck"]) {
        const fixture = await addScenario();
        const draftBefore = snapshot(await readDraft(fixture.draft));
        const studentBefore = snapshot(await Student.findById(fixture.student._id).lean());
        const update = Student.updateOne;
        const exists = MandatoryCourseRemovalRequest.exists;
        const originalError = console.error;
        let attempted = false;
        try {
          Student.updateOne = function (filter, ...args) {
            if (stage === "lock" && String(filter._id) === String(fixture.student._id)) {
              attempted = true;
              throw new Error("Private mandatory-add lock failure.");
            }
            return update.call(this, filter, ...args);
          };
          MandatoryCourseRemovalRequest.exists = function (filter) {
            if (stage === "recheck" && String(filter.student) === String(fixture.student._id) && filter.status === "APPROVED") {
              attempted = true;
              throw new Error("Private mandatory-add recheck failure.");
            }
            return exists.call(this, filter);
          };
          console.error = () => {};
          const result = await addMandatory(fixture);
          assert.equal(result.status, 500, stage);
          assert.equal(attempted, true, stage);
          assert.equal(JSON.stringify(result.data).includes("Private"), false);
        } finally { Student.updateOne = update; MandatoryCourseRemovalRequest.exists = exists; console.error = originalError; }
        assert.deepEqual(snapshot(await readDraft(fixture.draft)), draftBefore, stage);
        assert.deepEqual(snapshot(await Student.findById(fixture.student._id).lean()), studentBefore, stage);
        assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "PENDING", stage);
        assert.equal((await addMandatory(fixture)).status, 201, stage);
      }
    });

    if (integration) {
      await check("MongoDB enforces real unique schedule and partial pending-removal indexes", async () => {
        const scheduleIndexes = await Schedule.collection.listIndexes({ maxTimeMS: 10000 }).toArray();
        assert.ok(scheduleIndexes.some((index) => index.unique &&
          JSON.stringify(index.key) === JSON.stringify({ student: 1, academicTerm: 1 })));
        const removalIndexes = await MandatoryCourseRemovalRequest.collection.listIndexes({ maxTimeMS: 10000 }).toArray();
        assert.ok(removalIndexes.some((index) => index.unique &&
          JSON.stringify(index.key) === JSON.stringify({ student: 1, course: 1 }) && index.partialFilterExpression?.status === "PENDING"));
        const fixture = await scenario();
        const removalData = snapshot(fixture.removal.toObject());
        delete removalData._id;
        await assert.rejects(save(MandatoryCourseRemovalRequest, removalData), (error) => error.code === 11000);
        const scheduleData = snapshot(fixture.draft.toObject());
        delete scheduleData._id;
        await assert.rejects(save(Schedule, scheduleData), (error) => error.code === 11000);
        assert.equal((await decide(fixture.removal, { status: "REJECTED", responseNote: "First request reviewed." })).status, 200);
        const next = await save(MandatoryCourseRemovalRequest, removalData);
        assert.equal(next.status, "PENDING");
      });
      await check("invalid new decisions and invalid enum updates cannot be persisted through Mongoose", async () => {
        const fixture = await scenario();
        const original = snapshot(await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean());
        for (const status of ["APPROVED", "REJECTED"]) {
          const requestDocument = await MandatoryCourseRemovalRequest.findById(fixture.removal._id);
          requestDocument.status = status;
          await assert.rejects(requestDocument.save(), (error) => Boolean(error.name === "ValidationError" &&
            error.errors.responseNote && error.errors.decidedBy && error.errors.decidedAt));
        }
        await assert.rejects(MandatoryCourseRemovalRequest.updateOne({ _id: fixture.removal._id },
          { $set: { status: "UNEXPECTED" } }, { runValidators: true }), (error) => error.name === "ValidationError");
        assert.deepEqual(snapshot(await MandatoryCourseRemovalRequest.findById(fixture.removal._id).lean()), original);
      });

      // These barriers run only against MongoDB. The offline transaction
      // adapter serializes callbacks and cannot demonstrate a write conflict.
      for (const phantom of [false, true]) {
        await check(`MongoDB ${phantom ? "newly submitted" : "pending"} removal approval defeats an in-flight stale mandatory addition`, async () => {
          const fixture = await addScenario({ request: phantom ? false : {} });
          const studentBefore = snapshot(await Student.findById(fixture.student._id).lean());
          const draftBefore = snapshot(await readDraft(fixture.draft));
          const update = Student.updateOne;
          const cas = Schedule.findOneAndUpdate;
          let release;
          let reached;
          let blocked = false;
          const gate = new Promise((resolve) => { release = resolve; });
          const arrived = new Promise((resolve) => { reached = resolve; });
          const intercept = async (run) => {
            if (!blocked) { blocked = true; reached(); await gate; }
            return run();
          };
          let addition;
          try {
            Student.updateOne = function (filter, ...args) {
              if (String(filter._id) === String(fixture.student._id) && !blocked) return intercept(() => update.call(this, filter, ...args));
              return update.call(this, filter, ...args);
            };
            // Baseline fallback lets the same assertion reproduce the old bug
            // before the Student serialization lock was introduced.
            Schedule.findOneAndUpdate = function (filter, ...args) {
              if (String(filter._id) === String(fixture.draft._id) && !blocked) return intercept(() => cas.call(this, filter, ...args));
              return cas.call(this, filter, ...args);
            };
            addition = addMandatory(fixture);
            await bounded(arrived, "Mandatory addition reached the commit barrier", 15000);
            if (phantom) fixture.removal = await save(MandatoryCourseRemovalRequest, { student: fixture.student._id,
              advisor: advisor._id, course: removedCourse._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "Submitted while addition was in flight." });
            const decision = await decide(fixture.removal);
            assert.equal(decision.status, 200);
            assert.equal(decision.data.decision.updatedSchedules, 0);
            release();
            const result = await addition;
            assert.equal(result.status, 409, "A stale mandatory addition must not undo an approved removal.");
          } finally {
            release();
            if (addition) await addition.catch(() => {});
            Student.updateOne = update;
            Schedule.findOneAndUpdate = cas;
          }
          assert.deepEqual(snapshot(await readDraft(fixture.draft)), draftBefore);
          const studentAfter = snapshot(await Student.findById(fixture.student._id).lean());
          assert.equal(studentAfter.__v, studentBefore.__v + 1, "Only the successful approval commits a student lock.");
          delete studentBefore.__v;
          delete studentAfter.__v;
          assert.deepEqual(studentAfter, studentBefore);
          assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "APPROVED");
        });
      }
      await check("MongoDB addition that wins the lock is subsequently removed by a concurrent approval", async () => {
        const fixture = await addScenario();
        const cas = Schedule.findOneAndUpdate;
        const update = Student.updateOne;
        let release;
        let reached;
        let approvalReached;
        let intercepted = false;
        let approving = false;
        const gate = new Promise((resolve) => { release = resolve; });
        const arrived = new Promise((resolve) => { reached = resolve; });
        const approvalArrived = new Promise((resolve) => { approvalReached = resolve; });
        let addition;
        let decision;
        try {
          Schedule.findOneAndUpdate = async function (filter, ...args) {
            if (String(filter._id) === String(fixture.draft._id) && !intercepted) {
              intercepted = true; reached(); await gate;
            }
            return cas.call(this, filter, ...args);
          };
          Student.updateOne = function (filter, ...args) {
            if (approving && String(filter._id) === String(fixture.student._id)) approvalReached();
            return update.call(this, filter, ...args);
          };
          addition = addMandatory(fixture);
          await bounded(arrived, "Mandatory addition acquired its student lock", 15000);
          approving = true;
          decision = decide(fixture.removal);
          await bounded(approvalArrived, "Concurrent approval attempted the same lock", 15000);
          release();
          assert.equal((await addition).status, 201);
          const result = await decision;
          assert.equal(result.status, 200);
          assert.equal(result.data.decision.updatedSchedules, 1);
        } finally {
          release();
          await Promise.allSettled([addition, decision].filter(Boolean));
          Schedule.findOneAndUpdate = cas;
          Student.updateOne = update;
        }
        const saved = await readDraft(fixture.draft);
        assert.deepEqual(saved.entries, []);
        assert.equal(saved.registeredCreditHours, 0);
        assert.equal(saved.version, 4);
      });
      await check("MongoDB retries an approval against a concurrent real non-mandatory course removal without restoring either course", async () => {
        const fixture = await scenario();
        const initial = await Schedule.findById(fixture.draft._id);
        initial.entries[1].isMandatory = false;
        await initial.save();
        const saveSchedule = Schedule.prototype.save;
        let edited = false;
        let externalResult;
        try {
          Schedule.prototype.save = async function (options) {
            if (String(this._id) === String(fixture.draft._id) && options?.session && !edited) {
              edited = true;
              externalResult = await request(
                `/api/advising-students/${fixture.student.studentId}/draft-schedule/courses/${keptCourse._id}`,
                otherCoordinator, { academicTerm: String(currentTerm._id), version: 2 }, { method: "DELETE" });
              assert.equal(externalResult.status, 200, JSON.stringify(externalResult.data));
            }
            return saveSchedule.call(this, options);
          };
          const response = await decide(fixture.removal);
          assert.equal(response.status, 200);
          assert.equal(edited, true);
        } finally { Schedule.prototype.save = saveSchedule; }
        const saved = await readDraft(fixture.draft);
        assert.deepEqual(saved.entries, []);
        assert.equal(saved.version, 4);
        assert.equal(saved.registeredCreditHours, 0);
        const stale = await request(
          `/api/advising-students/${fixture.student.studentId}/draft-schedule/courses/${keptCourse._id}`,
          otherCoordinator, { academicTerm: String(currentTerm._id), version: 2 }, { method: "DELETE" });
        assert.equal(stale.status, 409);
        assert.deepEqual(snapshot(await readDraft(fixture.draft)), snapshot(saved));
      });
      await check("MongoDB processing that wins a schedule write conflict is preserved by the approval transaction retry", async () => {
        const fixture = await scenario();
        const saveSchedule = Schedule.prototype.save;
        let processed;
        try {
          Schedule.prototype.save = async function (options) {
            if (String(this._id) === String(fixture.draft._id) && options?.session && !processed) {
              // A controlled concurrent DB writer exercises the actual MongoDB
              // conflict/retry; this does not claim to test a processing API.
              await Schedule.updateOne({ _id: fixture.draft._id, status: "DRAFT", version: 2 }, {
                $set: { status: "PROCESSED", processedAt: new Date(), lastUpdatedBy: otherCoordinator._id },
                $inc: { version: 1 },
              }, { runValidators: true });
              processed = snapshot(await readDraft(fixture.draft));
            }
            return saveSchedule.call(this, options);
          };
          const result = await decide(fixture.removal);
          assert.equal(result.status, 200);
          assert.equal(result.data.decision.updatedSchedules, 0);
          assert.ok(processed);
        } finally { Schedule.prototype.save = saveSchedule; }
        assert.deepEqual(snapshot(await readDraft(fixture.draft)), processed);
        assert.equal((await MandatoryCourseRemovalRequest.findById(fixture.removal._id)).status, "APPROVED");
      });
    }

    if (process.argv.includes("--ui")) {
      const { runRemovalDecisionUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteMandatoryCourseRemoval.mjs")));
      await runRemovalDecisionUi({ baseUrl, coordinator, otherCoordinator, administrator, advisorUser,
        scenario, token, check, request, decide, readDraft });
    }
    console.log(`${passed} requirement-69 checks passed (${integration ? "isolated MongoDB" : "controlled models"}).`);
  } catch (error) {
    failure = error;
  } finally {
    const cleanupErrors = [];
    try { await closeServer(server); } catch (error) { cleanupErrors.push(error); }
    try { if (restore) restore(); } catch (error) { cleanupErrors.push(error); }
    try { if (integration) await cleanupOwnedDatabase(ownership); } catch (error) { cleanupErrors.push(error); }
    try { await bounded(mongoose.disconnect(), "MongoDB disconnect"); } catch (error) { cleanupErrors.push(error); }
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    if (cleanupErrors.length) failure = new AggregateError(failure ? [failure, ...cleanupErrors] : cleanupErrors,
      "Requirement 69 failed or its isolated database cleanup could not be verified.");
  }
  if (failure) throw failure;
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
