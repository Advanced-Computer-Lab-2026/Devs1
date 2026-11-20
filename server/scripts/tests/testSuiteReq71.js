#!/usr/bin/env node
// Requirement 71: node scripts/tests/testSuiteReq71.js [--ui | --ui-only] [--integration].
// Default mode uses controlled models. Opt-in integration uses only a unique
// test database and never seeds or clears the configured application database.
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
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Schedule = require("../../src/models/Schedule");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const { installControlledModels } = require("./req69TestDatabase");
const { connectOwnedDatabase, initializeOwnedDatabase, cleanupOwnedDatabase } = require("./req71TestDatabase");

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
  const uiOnly = process.argv.includes("--ui-only");
  const databaseName = `devs1_req71_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const originalSecret = process.env.JWT_SECRET;
  let restore;
  let restoreUpdate;
  let server;
  let failUpdate = false;
  let ownership;
  let primaryError;
  try {
    if (integration) {
      const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
      assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
      ownership = await connectOwnedDatabase(uri, databaseName);
      await initializeOwnedDatabase(ownership);
      console.log(`Isolated MongoDB database: ${databaseName}`);
    } else {
      // Controlled-model tests do not connect to MongoDB. Keep unrelated
      // notification writes from waiting for Mongoose's production buffer
      // timeout; the service already treats notification failures as nonfatal.
      mongoose.set("bufferTimeoutMS", 50);
      restore = installControlledModels();
      console.log("Using controlled models. MongoDB atomic writes require --integration.");
      // Simulate atomic conditional updates, while checking the real service's
      // filter and validation options. This does not prove MongoDB concurrency.
      const originalUpdate = Schedule.findOneAndUpdate;
      let updateQueue = Promise.resolve();
      Schedule.findOneAndUpdate = async (filter, update, options) => {
        const previous = updateQueue;
        let release;
        updateQueue = new Promise((resolve) => { release = resolve; });
        await previous;
        try {
          assert.equal(options.runValidators, true);
          assert.equal(options.new, true);
          assert.equal(filter.status, "DRAFT");
          assert.equal(filter.scheduleType, "ADVISING");
          for (const key of ["_id", "student", "academicTerm", "version"]) assert.ok(filter[key]);
          if (failUpdate) throw new Error("Simulated private update failure");
          const document = await Schedule.findOne(filter);
          if (!document) return null;
          document.set(update.$set);
          document.version += update.$inc.version;
          await document.save(options.session ? { session: options.session } : {});
          return document;
        } finally { release(); }
      };
      restoreUpdate = () => { Schedule.findOneAndUpdate = originalUpdate; };
    }
    const save = async (Model, data) => {
      const document = new Model(data);
      await document.save();
      return document;
    };
    let nextUser = 0;
    const userFixture = (role, input = {}) => {
      nextUser += 1;
      return save(User, { username: `sample-addition-${nextUser}`, fullName: `Sample User ${nextUser}`,
        email: `addition.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture", role, ...input });
    };
    const coordinator = await userFixture("COORDINATOR");
    const administrator = await userFixture("ADMINISTRATOR");
    const advisorUser = await userFixture("ADVISOR");
    const advisor = await save(Advisor, { user: advisorUser._id });
    const inactive = await userFixture("COORDINATOR", { accountStatus: "INACTIVE" });
    const removedUser = await userFixture("ADVISOR");
    await save(Advisor, { user: removedUser._id, advisingSystemStatus: "REMOVED" });
    const day = 86400000;
    const termFixture = (academicYear, offset = 0) => {
      const now = Date.now() + offset * day;
      return save(AcademicTerm, { academicYear, season: "WINTER",
        termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 150 * day),
        teachingStartDate: new Date(now), teachingEndDate: new Date(now + 100 * day),
        registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
        advisingStartDate: new Date(now - day), advisingDeadline: new Date(now + 20 * day),
        wholeScheduleSwapDeadline: new Date(now + 20 * day) });
    };
    const term = await termFixture("2026/2027");
    const previousTerm = await termFixture("2025/2026", -370);
    const otherTerm = await termFixture("2027/2028", 370);
    let nextCourse = 710;
    const offeredCourse = async (student, hours = 2, input = {}, offeringInput = {}) => {
      nextCourse += 1;
      const courseNumber = nextCourse;
      const major = student.major || "CS";
      const course = await save(Course, { code: `TEST ${courseNumber}`, name: `Sample Course ${courseNumber}`,
        creditHours: hours, lectureHours: hours, courseType: "CORE", faculty: student.faculty, majors: [major],
        recommendedSemester: student.currentSemester, offeringSeasons: ["WINTER"], ...input });
      const groups = Array.from({ length: Math.ceil(hours / 2) }, (_, index) => ({
        type: "LECTURE", major, groupNumber: 1, day: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY"][index],
        frequency: hours % 2 && index === Math.ceil(hours / 2) - 1 ? "BIWEEKLY" : "WEEKLY",
        startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, assignedStudentCount: 0,
      }));
      const offering = await save(CourseOffering, { course: course._id, academicTerm: term._id, publicationStatus: "PUBLISHED",
        instructors: [{ fullName: "Dr. Sample Instructor", email: "sample.instructor@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups: [{ major, semester: student.currentSemester, studyGroup: "1" }], groups, ...offeringInput });
      return { course, offering };
    };
    let nextStudent = 71000;
    const scenario = async ({ draft = true, student: studentInput = {}, hours = 0, targetHours = 2,
      term: selectedTerm = term, pendingRemoval = false } = {}) => {
      nextStudent += 1;
      const studentNumber = nextStudent;
      const user = await userFixture("STUDENT");
      const student = await save(Student, { user: user._id, studentId: `90-${studentNumber}`, faculty: `ADDITION_${studentNumber}`,
        studentType: "ADVISING", major: "CS", currentSemester: 5, gpa: 2,
        academicStanding: "GOOD_ACADEMIC_STANDING", ...studentInput });
      const target = await offeredCourse(student, targetHours);
      const entries = [];
      const selectedCourses = [];
      let remaining = hours;
      while (remaining > 0) {
        const selected = await offeredCourse(student, Math.min(remaining, 8));
        selectedCourses.push(selected);
        entries.push({ course: selected.course._id, courseOffering: selected.offering._id,
          creditHours: selected.course.creditHours, isMandatory: false });
        remaining -= selected.course.creditHours;
      }
      let mandatoryCourse;
      if (pendingRemoval) {
        const mandatory = await offeredCourse(student);
        mandatoryCourse = mandatory.course;
        await save(AcademicRecord, { student: student._id, course: mandatory.course._id, academicTerm: previousTerm._id,
          status: "FAILED", grade: "F", creditHours: mandatory.course.creditHours });
        await save(MandatoryCourseRemovalRequest, { student: student._id, course: mandatory.course._id,
          advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "Makeup eligibility needs review." });
        entries.push({ course: mandatory.course._id, courseOffering: mandatory.offering._id, creditHours: 2, isMandatory: true });
      }
      const schedule = draft ? await save(Schedule, { student: student._id, academicTerm: selectedTerm._id,
        scheduleType: "ADVISING", status: "DRAFT", version: 2,
        registeredCreditHours: entries.reduce((total, entry) => total + entry.creditHours, 0), entries }) : null;
      return { user, student, target, schedule, mandatoryCourse, selectedCourses };
    };
    const record = (fixture, course, input = {}) => save(AcademicRecord, { student: fixture.student._id,
      course: course._id, academicTerm: previousTerm._id, status: "COMPLETED", grade: "B", creditHours: course.creditHours, ...input });
    const approval = (fixture, input = {}) => {
      const standard = fixture.student.currentSemester >= 8 ? 24 : fixture.student.currentSemester === 7 ? 28 :
        fixture.student.currentSemester >= 5 ? 30 : 34;
      const requestedItems = input.requestedItems || [{ course: fixture.target.course._id, requestedHours: 2,
        pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }];
      const totalRequestedHours = requestedItems.reduce((total, item) => total + item.requestedHours, 0);
      const totalCost = requestedItems.reduce((total, item) => total + item.subtotal, 0);
      const maximum = Math.min(34, standard + 3);
      const totalAllowed = input.totalAllowedCreditHours ?? Math.min(34, standard + totalRequestedHours);
      const snapshotInput = input.eligibilitySnapshot || {};
      return save(ExtraHoursRequest, { student: fixture.student._id, requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems, totalRequestedHours, standardCreditHourAllowance: standard, totalAllowedCreditHours: totalAllowed, totalCost,
        eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false, graduatingWithinOneYear: false,
          currentCreditHours: standard, resultingCreditHours: totalAllowed, maximumCreditHours: maximum,
          eligible: totalAllowed <= maximum, ...snapshotInput },
        decisionStatus: "APPROVED", decidedBy: coordinator._id, decidedAt: new Date(), settlementStatus: "PAID",
        ...Object.fromEntries(Object.entries(input).filter(([key]) => key !== "eligibilitySnapshot")) });
    };
    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(require("cors")());
    app.use(express.json({ limit: "5mb" }));
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, actor = coordinator, body, method = body === undefined ? "GET" : "POST") => {
      const response = await fetch(`${baseUrl}${url}`, { method,
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json", ...(actor ? { Authorization: `Bearer ${token(actor)}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, data: await response.json() };
    };
    const bodyFor = (fixture) => ({ academicTerm: String(term._id), courseOffering: String(fixture.target.offering._id), version: 2 });
    const add = (fixture, actor = coordinator, body = bodyFor(fixture)) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses`, actor, body);
    const extraHoursEligibility = (fixture, actor = advisorUser) =>
      request(`/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${term._id}`, actor, undefined, "GET");
    const submitExtraHours = async (fixture, actor = advisorUser, course = fixture.target, requestedHours = 2) =>
      request(`/api/advising-students/${fixture.student.studentId}/extra-hours-requests`, actor, {
        academicTerm: String(term._id), version: (await read(fixture)).version,
        items: [{ course: String(course.course._id), requestedHours }],
      });
    const removeBodyFor = (fixture, version = fixture.schedule.version) =>
      ({ academicTerm: String(fixture.schedule.academicTerm), version });
    const remove = (fixture, courseId, actor = coordinator, body = removeBodyFor(fixture)) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses/${courseId}`,
        actor, body, "DELETE");
    const read = (fixture) => Schedule.findById(fixture.schedule._id).lean();
    const rawRequest = async (fixture, rawBody, authorization = `Bearer ${token(coordinator)}`) => {
      const response = await fetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/draft-schedule/courses`, {
        method: "POST", signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
        body: rawBody,
      });
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, data };
    };
    const allSettledValues = async (tasks) => {
      const results = await Promise.allSettled(tasks);
      const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (errors.length) throw new AggregateError(errors, "Concurrent test requests failed.");
      return results.map((result) => result.value);
    };

    const runBackendChecks = async () => {
    await check("only active persisted advising staff can add courses", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [administrator, 403], [inactive, 403], [removedUser, 403],
        [{ _id: administrator._id, role: "COORDINATOR" }, 401], [{ _id: id(), role: "COORDINATOR" }, 401]]) {
        assert.equal((await add(fixture, actor)).status, status);
      }
      assert.equal((await read(fixture)).entries.length, 0);
    });
    await check("Joi rejects invalid identifiers, versions, nested input and server-owned fields", async () => {
      const fixture = await scenario();
      const before = snapshot(await read(fixture));
      for (const field of ["academicTerm", "courseOffering"]) {
        for (const value of [undefined, null, "", " ", "bad", "a".repeat(23), "a".repeat(25), "g".repeat(24),
          123, false, [], {}, { $ne: null }, [String(id())]]) {
          assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), [field]: value })).status, 400, `${field}: ${JSON.stringify(value)}`);
        }
      }
      for (const value of [undefined, null, 0, -1, "2", true, [], {}, 1.5, Number.MAX_VALUE]) {
        assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), version: value })).status, 400);
      }
      for (const field of ["creditHours", "registeredCreditHours", "isMandatory", "addedThroughExtraHours", "extraHoursRequest",
        "entries", "student", "studentId", "lastUpdatedBy", "scheduleType", "status", "lectureGroupNumber", "tutorialGroupNumber",
        "labGroupNumber", "bachelorProject", "__v", "unexpected"]) {
        assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), [field]: "untrusted" })).status, 400, field);
      }
      for (const value of ["bad", "9-12345", "90-1234", "900-12345", "90_12345", "90-123456", "AA-ABCDE", "<script>"]) {
        assert.equal((await request(`/api/advising-students/${encodeURIComponent(value)}/draft-schedule/courses`, coordinator, bodyFor(fixture))).status, 400);
      }
      assert.deepEqual(snapshot(await read(fixture)), before);
      assert.equal((await read(fixture)).version, 2);
    });
    await check("both staff roles add only the selected course with server-owned hours and no slots or capacity changes", async () => {
      for (const actor of [advisorUser, coordinator]) {
        const fixture = await scenario({ hours: 4 });
        const before = await read(fixture);
        const offeringsBefore = snapshot(await CourseOffering.find({ academicTerm: term._id }).lean());
        const response = await add(fixture, actor);
        assert.equal(response.status, 201);
        const saved = await read(fixture);
        assert.deepEqual(snapshot(saved.entries.slice(0, -1)), snapshot(before.entries));
        assert.equal(saved.entries.at(-1).isMandatory, false);
        assert.equal(saved.entries.at(-1).addedThroughExtraHours, false);
        assert.equal(String(saved.entries.at(-1).course), String(fixture.target.course._id));
        assert.equal(saved.entries.at(-1).lectureGroupNumber, undefined);
        assert.equal(saved.registeredCreditHours, 6);
        assert.equal(saved.version, 3);
        assert.equal(String(saved.lastUpdatedBy), String(actor._id));
        assert.equal(response.data.draft.version, 3);
        assert.deepEqual(snapshot(await CourseOffering.find({ academicTerm: term._id }).lean()), offeringsBefore);
        assert.equal((await request("/api/schedules/me/current", fixture.user)).status, 403);
      }
    });
    await check("duplicate and stale-version requests cannot change a saved course twice", async () => {
      const fixture = await scenario();
      assert.equal((await add(fixture)).status, 201);
      const before = snapshot(await read(fixture));
      assert.equal((await add(fixture)).status, 409);
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), version: 3 })).status, 409);
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("missing, locked, inactive and mismatched-term drafts reject additions", async () => {
      const missing = await scenario({ draft: false });
      assert.equal((await add(missing)).status, 409);
      for (const status of Schedule.schema.path("status").enumValues.filter((value) => value !== "DRAFT")) {
        const fixture = await scenario();
        fixture.schedule.status = status;
        await fixture.schedule.save();
        const before = snapshot(await read(fixture));
        assert.equal((await add(fixture)).status, 409);
        assert.deepEqual(snapshot(await read(fixture)), before);
      }
      const fixture = await scenario({ term: otherTerm });
      assert.equal((await add(fixture)).status, 409);
      const inactiveStudent = await scenario({ student: { enrollmentStatus: "INACTIVE" } });
      assert.equal((await add(inactiveStudent)).status, 409);
      const inactiveAccount = await scenario();
      inactiveAccount.user.accountStatus = "INACTIVE";
      await inactiveAccount.user.save();
      assert.equal((await add(inactiveAccount)).status, 409);
    });
    await check("semester 1-2 advising records and closed advising periods reject additions", async () => {
      for (const currentSemester of [1, 2]) assert.equal((await add(await scenario({ student: { currentSemester } }))).status, 409);
      const fixture = await scenario();
      const start = term.advisingStartDate;
      const end = term.advisingDeadline;
      try {
        term.advisingDeadline = new Date(Date.now() - day);
        await term.save();
        assert.equal((await add(fixture)).status, 409);
        term.advisingDeadline = end;
        term.advisingStartDate = new Date(Date.now() + day);
        await term.save();
        assert.equal((await add(fixture)).status, 409);
      } finally { term.advisingStartDate = start; term.advisingDeadline = end; await term.save(); }
    });
    await check("eligibility is rechecked after a pass, prerequisite or offering change", async () => {
      for (const change of ["completed", "prerequisite", "unpublished", "season", "progression", "missing"]) {
        const fixture = await scenario();
        if (change === "completed") await record(fixture, fixture.target.course);
        if (change === "prerequisite") { fixture.target.course.prerequisites = [id()]; await fixture.target.course.save(); }
        if (change === "unpublished") { fixture.target.offering.publicationStatus = "UNPUBLISHED"; await fixture.target.offering.save(); }
        if (change === "season") { fixture.target.course.offeringSeasons = ["SPRING"]; await fixture.target.course.save(); }
        if (change === "progression") { fixture.student.currentSemester = 3; await fixture.student.save(); }
        const body = change === "missing" ? { ...bodyFor(fixture), courseOffering: String(id()) } : bodyFor(fixture);
        assert.equal((await add(fixture, coordinator, body)).status, 409);
        assert.equal((await read(fixture)).entries.length, 0);
      }
    });
    await check("mandatory courses must be selected first and cannot be added through the non-mandatory action", async () => {
      const fixture = await scenario();
      const mandatory = await offeredCourse(fixture.student);
      await record(fixture, mandatory.course, { status: "FAILED", grade: "F" });
      assert.equal((await add(fixture)).status, 409);
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), courseOffering: String(mandatory.offering._id) })).status, 409);
      fixture.schedule.entries.push({ course: mandatory.course._id, courseOffering: mandatory.offering._id,
        creditHours: 2, isMandatory: true });
      fixture.schedule.registeredCreditHours = 2;
      await fixture.schedule.save();
      assert.equal((await add(fixture)).status, 201);
      assert.equal((await read(fixture)).registeredCreditHours, 4);
      const removed = await scenario();
      await record(removed, removed.target.course, { status: "UNATTENDED", grade: "FA" });
      await save(MandatoryCourseRemovalRequest, { student: removed.student._id, course: removed.target.course._id, advisor: advisor._id,
        reasonType: "MAKEUP_ELIGIBILITY", reason: "Makeup eligibility confirmed.", status: "APPROVED",
        responseNote: "Confirmed.", decidedBy: coordinator._id, decidedAt: new Date() });
      assert.equal((await add(removed)).status, 201);
    });
    await check("standard and probation allowances enforce the exact remaining-hour boundary", async () => {
      for (const [currentSemester, limit] of [[3, 34], [4, 34], [5, 30], [6, 30], [7, 28], [8, 24], [10, 24]]) {
        const exact = await scenario({ hours: limit - 2, student: { currentSemester } });
        assert.equal((await add(exact)).status, 201);
        const over = await scenario({ hours: limit - 1, student: { currentSemester } });
        assert.equal((await add(over)).status, 409);
      }
      for (const [currentSemester, limit] of [[3, 26], [5, 23], [7, 21], [8, 18]]) {
        const exact = await scenario({ hours: limit - 2, student: { currentSemester, gpa: 4, academicStanding: "PROBATION" } });
        assert.equal((await add(exact)).status, 201);
        const over = await scenario({ hours: limit - 1, student: { currentSemester, gpa: 4, academicStanding: "PROBATION" } });
        await approval(over);
        assert.equal((await add(over)).status, 409);
      }
    });
    await check("the transcript GPA takes precedence over stale stored academic standing", async () => {
      const probation = await scenario({ hours: 22 });
      const failed = await offeredCourse(probation.student);
      await record(probation, failed.course, { status: "FAILED", grade: "F" });
      probation.schedule.entries.push({ course: failed.course._id, courseOffering: failed.offering._id,
        creditHours: 2, isMandatory: true });
      await probation.schedule.save();
      assert.equal((await add(probation)).status, 409);
      const recovered = await scenario({ hours: 28, student: { gpa: 4, academicStanding: "PROBATION" } });
      const passedCourse = await offeredCourse(recovered.student);
      await record(recovered, passedCourse.course);
      assert.equal((await add(recovered)).status, 201);
    });
    await check("unknown and prototype grade names cannot erase probation or replace a legitimate latest grade", async () => {
      const invalidGrades = [...Object.getOwnPropertyNames(Object.prototype), "UNKNOWN", "b", "", null, undefined];
      for (const context of ["storedGpa", "storedStanding", "transcript"]) {
        const fixture = await scenario({ hours: 22, student: {
          gpa: context === "storedGpa" ? 4 : 2,
          academicStanding: context === "storedStanding" ? "PROBATION" : "GOOD_ACADEMIC_STANDING",
        } });
        const history = await offeredCourse(fixture.student);
        if (context === "transcript") await record(fixture, history.course, { grade: "D+" });
        const invalid = await record(fixture, history.course, { status: "DROPPED", grade: "UNKNOWN", attemptType: "SECOND_MAKEUP" });
        const before = snapshot(await read(fixture));
        for (const grade of invalidGrades) {
          invalid.grade = grade;
          await invalid.save();
          assert.equal((await add(fixture)).status, 409, `${context}: ${String(grade)}`);
          assert.deepEqual(snapshot(await read(fixture)), before, `${context}: ${String(grade)}`);
        }
      }
      const exact = await scenario({ hours: 21, student: { gpa: 4, academicStanding: "PROBATION" } });
      const unrelated = await offeredCourse(exact.student);
      await record(exact, unrelated.course, { status: "DROPPED", grade: "constructor" });
      assert.equal((await add(exact)).status, 201);
      assert.equal((await read(exact)).registeredCreditHours, 23);
    });
    await check("valid grade weights, attempt chronology and the 3.69/3.70 probation boundary remain correct", async () => {
      const { calculateGpa, standingForGpa, GRADE_POINTS } = require("../../src/services/gpaService");
      const attempt = (courseKey, grade, creditHours = 2, input = {}) => ({ courseKey, grade, creditHours,
        academicYear: "2025/2026", season: "WINTER", attemptType: "REGULAR", ...input });
      for (const [grade, points] of Object.entries(GRADE_POINTS)) {
        assert.equal(calculateGpa([attempt("grade", grade)]), points, grade);
      }
      assert.equal(calculateGpa([attempt("first", "A", 2), attempt("second", "C", 4)]), 2.33);
      assert.equal(calculateGpa([attempt("same", "F"), attempt("same", "B", 2, { attemptType: "FIRST_MAKEUP" }),
        attempt("same", "A", 2, { attemptType: "SECOND_MAKEUP" })]), 1);
      assert.equal(calculateGpa([attempt("same", "A"), attempt("same", "B", 2, { season: "SPRING" }),
        attempt("same", "C", 2, { academicYear: "2026/2027" })]), 3);
      for (const grade of Object.getOwnPropertyNames(Object.prototype)) {
        assert.equal(calculateGpa([attempt("same", "D+"), attempt("same", grade, 2, { attemptType: "SECOND_MAKEUP" })]), 3.7);
        assert.equal(calculateGpa([attempt("invalid", grade)]), null);
      }
      const nearlyProbation = [attempt("rounding", "C-", 1), ...Array.from({ length: 10 }, (_, index) =>
        attempt(`boundary-${index}`, "D+", index === 9 ? 3 : 4))];
      assert.equal(calculateGpa(nearlyProbation), 3.69);
      assert.equal(standingForGpa(calculateGpa(nearlyProbation)), "GOOD_ACADEMIC_STANDING");
      assert.equal(standingForGpa(calculateGpa([attempt("boundary", "D+")])), "PROBATION");
      for (const [gpa, expected] of [[3.69, 201], [3.7, 409]]) {
        const fixture = await scenario({ hours: 22, student: { gpa, academicStanding: "GOOD_ACADEMIC_STANDING" } });
        const before = snapshot(await read(fixture));
        assert.equal((await add(fixture)).status, expected);
        if (expected === 409) assert.deepEqual(snapshot(await read(fixture)), before);
        else assert.equal((await read(fixture)).registeredCreditHours, 24);
      }
    });
    await check("Req83 approved courses stay reserved; rejection and withdrawal release them without changing course eligibility", async () => {
      const fixture = await scenario({ hours: 30 });
      const approved = await approval(fixture);
      const targetId = String(fixture.target.course._id);
      const approvedOptions = await extraHoursEligibility(fixture);
      assert.equal(approvedOptions.status, 200);
      assert.ok(approvedOptions.data.courses.some((course) => course.courseId === targetId),
        "An approved request must not hide the course from the general eligible-course list.");
      assert.equal(approvedOptions.data.extraHours.options.some((course) => course.courseId === targetId), false,
        "A previously approved course must not be offered for another extra-hours request.");
      const beforeDuplicate = await ExtraHoursRequest.countDocuments({ student: fixture.student._id });
      assert.equal((await submitExtraHours(fixture)).status, 409,
        "The API must reject a direct submission for an already approved course.");
      assert.equal(await ExtraHoursRequest.countDocuments({ student: fixture.student._id }), beforeDuplicate,
        "A rejected duplicate submission must not persist a new request.");

      approved.decisionStatus = "REJECTED";
      approved.settlementStatus = "NONE";
      await approved.save();
      const rejectedOptions = await extraHoursEligibility(fixture);
      assert.ok(rejectedOptions.data.extraHours.options.some((course) => course.courseId === targetId),
        "A rejected request must release its course for a new request.");
      const resubmitted = await submitExtraHours(fixture);
      assert.equal(resubmitted.status, 201);
      const requestId = resubmitted.data.request.requestId;
      const withdraw = await request(`/api/advising-students/students/${fixture.student.studentId}/extra-hours-requests/${requestId}/withdraw`,
        advisorUser, {}, "POST");
      assert.equal(withdraw.status, 200);
      const withdrawnOptions = await extraHoursEligibility(fixture);
      assert.ok(withdrawnOptions.data.extraHours.options.some((course) => course.courseId === targetId),
        "A withdrawn request must release its course for a new request.");
    });
    await check("extra-hours course stays out of the draft until its own request is approved and settled", async () => {
      const pending = await scenario({ hours: 30 });
      const pendingSubmission = await submitExtraHours(pending);
      assert.equal(pendingSubmission.status, 201);
      const pendingView = await extraHoursEligibility(pending);
      const pendingCourseId = String(pending.target.course._id);
      assert.equal(pendingView.data.extraHours.pendingCoordinatorDecision, true);
      assert.equal(pendingView.data.extraHours.courseRequestStatuses[pendingCourseId], "PENDING_COORDINATOR");
      assert.equal(pendingView.data.extraHours.options.some((course) => course.courseId === pendingCourseId), false);
      assert.equal((await add(pending)).status, 409);

      const unpaid = await scenario({ hours: 30 });
      await approval(unpaid, { settlementStatus: "AWAITING_PAYMENT_CHOICE" });
      const unpaidView = await extraHoursEligibility(unpaid);
      const unpaidCourseId = String(unpaid.target.course._id);
      assert.equal(unpaidView.data.extraHours.courseRequestStatuses[unpaidCourseId], "AWAITING_SETTLEMENT");
      assert.equal(unpaidView.data.extraHours.options.some((course) => course.courseId === unpaidCourseId), false);
      assert.equal(unpaidView.data.creditHourSummary.activatedExtraHourGrants.some((grant) => grant.courseId === unpaidCourseId), false);
      assert.equal((await add(unpaid)).status, 409);

      const settled = await scenario({ hours: 30 });
      await approval(settled);
      const settledView = await extraHoursEligibility(settled);
      const settledCourseId = String(settled.target.course._id);
      assert.ok(settledView.data.creditHourSummary.activatedExtraHourGrants.some((grant) =>
        grant.courseId === settledCourseId && grant.hours === 2 && grant.totalAllowed === 32));
      assert.equal(settledView.data.extraHours.options.some((course) => course.courseId === settledCourseId), false);
      assert.equal((await add(settled)).status, 201);
    });
    await check("extra-hours requests stay sequential through coordinator decision, student settlement and draft addition", async () => {
      const fixture = await scenario({ hours: 30 });
      const otherCourse = await offeredCourse(fixture.student, 1);

      await approval(fixture, { settlementStatus: "AWAITING_PAYMENT_CHOICE" });
      let eligibility = await extraHoursEligibility(fixture);
      assert.equal(eligibility.data.extraHours.canRequest, false);
      assert.match(eligibility.data.extraHours.message, /pay or confirm/i);
      assert.equal((await submitExtraHours(fixture, advisorUser, otherCourse)).status, 409,
        "A second course cannot be requested while the approved course awaits payment choice.");

      const approvedAndPaid = await ExtraHoursRequest.findOne({ student: fixture.student._id });
      approvedAndPaid.settlementStatus = "PAID";
      await approvedAndPaid.save();
      eligibility = await extraHoursEligibility(fixture);
      assert.equal(eligibility.data.extraHours.canRequest, false);
      assert.match(eligibility.data.extraHours.message, /add all approved and settled courses/i);
      assert.equal((await submitExtraHours(fixture, advisorUser, otherCourse)).status, 409,
        "A settled course must be added to the draft before the next request.");

      assert.equal((await add(fixture)).status, 201);
      eligibility = await extraHoursEligibility(fixture);
      assert.equal(eligibility.data.extraHours.canRequest, true);
      assert.equal((await submitExtraHours(fixture, advisorUser, otherCourse, 1)).status, 201,
        "After the prior approved course is in the draft, the remaining capacity can be requested.");
    });
    await check("approved extra hours require activation, the correct course and sufficient approved hours", async () => {
      for (const input of [{ decisionStatus: "PENDING" }, { decisionStatus: "REJECTED" }, { settlementStatus: "AWAITING_PAYMENT_CHOICE" },
        { settlementStatus: "REFUNDED" }, { requestStatus: "WITHDRAWN" }, { academicTerm: otherTerm._id },
        { requestedItems: [{ course: id(), requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }] },
        { totalAllowedCreditHours: 31 }]) {
        const fixture = await scenario({ hours: 30 });
        await approval(fixture, input);
        assert.equal((await add(fixture)).status, 409);
      }
      for (const input of [{}, { settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT",
        deferredCharge: { confirmedAt: new Date(), status: "OUTSTANDING", amount: 1600 } }]) {
        const fixture = await scenario({ hours: 30 });
        await approval(fixture, input);
        assert.equal((await add(fixture)).status, 201);
        assert.equal((await read(fixture)).entries.at(-1).addedThroughExtraHours, true);
      }
    });
    await check("hour totals are recalculated and invalid stored references cannot bypass validation", async () => {
      const fixture = await scenario({ hours: 4 });
      fixture.schedule.registeredCreditHours = 0;
      await fixture.schedule.save();
      assert.equal((await add(fixture)).status, 201);
      assert.equal((await read(fixture)).registeredCreditHours, 6);
      const orphan = await scenario({ hours: 4 });
      orphan.schedule.entries[0].courseOffering = id();
      await orphan.schedule.save();
      assert.equal((await add(orphan)).status, 409);
      const staleHours = await scenario({ hours: 30 });
      staleHours.schedule.entries[0].creditHours = 0;
      staleHours.schedule.registeredCreditHours = 22;
      await staleHours.schedule.save();
      assert.equal((await add(staleHours)).status, 409);
      assert.equal((await read(staleHours)).version, 2);
    });
    await check("graduation and deferred-settlement boundaries cannot be bypassed with duplicate approvals", async () => {
      for (const input of [{ settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT" },
        { settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT", deferredCharge: { confirmedAt: new Date(), status: "REMOVED" } }]) {
        const fixture = await scenario({ hours: 30 });
        await approval(fixture, input);
        assert.equal((await add(fixture)).status, 409);
      }
      for (const graduatingWithinOneYear of [false, true]) {
        const fixture = await scenario({ hours: 30, targetHours: 4 });
        await approval(fixture, {
          requestedItems: [{ course: fixture.target.course._id, requestedHours: 4, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 3200 }],
          totalRequestedHours: 4, totalAllowedCreditHours: 34, totalCost: 3200,
          eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear, currentCreditHours: 30,
            resultingCreditHours: 34, maximumCreditHours: 34, eligible: true },
        });
        assert.equal((await add(fixture)).status, graduatingWithinOneYear ? 201 : 409);
      }
      const duplicate = await scenario({ hours: 30, targetHours: 4 });
      await approval(duplicate);
      await approval(duplicate);
      assert.equal((await add(duplicate)).status, 409);
    });
    await check("missing student references and offerings outside the student's faculty are rejected", async () => {
      const fixture = await scenario();
      const other = await scenario();
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), academicTerm: String(id()) })).status, 404);
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), courseOffering: String(other.target.offering._id) })).status, 409);
      assert.equal((await request("/api/advising-students/99-99999/draft-schedule/courses", coordinator, bodyFor(fixture))).status, 404);
      const normal = await scenario({ student: { studentType: "NORMAL", studyGroup: "1" } });
      assert.equal((await add(normal)).status, 404);
      const orphan = await scenario({ student: { user: id() } });
      assert.equal((await add(orphan)).status, 404);
      assert.equal((await read(fixture)).entries.length, 0);
    });
    await check("orphaned academic history and approval references cannot bypass mandatory or extra-hours checks", async () => {
      for (const input of [{ course: id() }, { academicTerm: id() }]) {
        const fixture = await scenario();
        await record(fixture, fixture.target.course, { status: "FAILED", grade: "F", ...input });
        assert.equal((await add(fixture)).status, 409);
        assert.equal((await read(fixture)).entries.length, 0);
      }
      for (const input of [{ decidedBy: id() }, { decidedBy: advisorUser._id }, { decidedAt: undefined },
        { requestingAdvisor: id() }, { requestedItems: [
          { course: id(), requestedHours: 1, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 800 },
        ], totalRequestedHours: 1 }]) {
        const fixture = await scenario({ hours: 30 });
        await approval(fixture, input);
        assert.equal((await add(fixture)).status, 409);
        assert.equal((await read(fixture)).version, 2);
      }
    });
    await check("concurrent additions use one draft version without lost entries or an over-limit schedule", async () => {
      const fixture = await scenario({ hours: 28 });
      const second = await offeredCourse(fixture.student);
      const results = await Promise.all([add(fixture), add(fixture, advisorUser, { ...bodyFor(fixture), courseOffering: String(second.offering._id) })]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      const saved = await read(fixture);
      assert.equal(saved.registeredCreditHours, 30);
      assert.equal(saved.version, 3);
      assert.equal(saved.entries.length, fixture.schedule.entries.length + 1);
    });
    await check("write failures preserve the draft and a safe retry can succeed", async () => {
      const fixture = await scenario();
      const originalUpdate = Schedule.findOneAndUpdate;
      const originalError = console.error;
      const before = snapshot(await read(fixture));
      try {
        if (integration) Schedule.findOneAndUpdate = async () => { throw new Error("Simulated private update failure"); };
        else failUpdate = true;
        console.error = () => {};
        const response = await add(fixture);
        assert.equal(response.status, 500);
        assert.equal(response.data.message, "Unable to add the course to the draft schedule.");
        assert.deepEqual(snapshot(await read(fixture)), before);
      } finally { failUpdate = false; Schedule.findOneAndUpdate = originalUpdate; console.error = originalError; }
      assert.equal((await add(fixture)).status, 201);
    });
    await check("expired, malformed, tampered and wrong-secret JWTs never reach a draft write", async () => {
      const fixture = await scenario();
      const before = snapshot(await read(fixture));
      const signed = token(coordinator);
      const invalidTokens = ["Bearer", "Basic example", "Bearer broken.jwt.value",
        `Bearer ${signed.slice(0, -5)}other`,
        `Bearer ${jwt.sign({ id: String(coordinator._id), role: "COORDINATOR" }, process.env.JWT_SECRET, { expiresIn: -1 })}`,
        `Bearer ${jwt.sign({ id: String(coordinator._id), role: "COORDINATOR" }, "different-secret")}`];
      for (const authorization of invalidTokens) {
        assert.equal((await rawRequest(fixture, JSON.stringify(bodyFor(fixture)), authorization)).status, 401);
      }
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("JSON transport boundaries and unknown oversized data cannot bypass Joi", async () => {
      const fixture = await scenario();
      const before = snapshot(await read(fixture));
      for (const body of ["", "{", "null", "true", "2", '"text"', "[]", "{}", JSON.stringify({ ...bodyFor(fixture), padding: "x".repeat(110000) })]) {
        assert.equal((await rawRequest(fixture, body)).status, 400);
      }
      assert.equal((await rawRequest(fixture, JSON.stringify({ ...bodyFor(fixture), padding: "x".repeat(5 * 1024 * 1024 + 1024) }))).status, 413);
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("uppercase ObjectIds and an unassigned DMET student use the selected offering", async () => {
      const fixture = await scenario({ student: { major: "DMET" } });
      assert.equal((await add(fixture, advisorUser, { ...bodyFor(fixture),
        academicTerm: String(term._id).toUpperCase(), courseOffering: String(fixture.target.offering._id).toUpperCase() })).status, 201);
      assert.equal(String((await read(fixture)).entries[0].course), String(fixture.target.course._id));
    });
    await check("same-version bursts persist exactly one complete addition and retries use the next version", async () => {
      const fixture = await scenario();
      const results = await allSettledValues(Array.from({ length: 24 }, (_, index) => add(fixture, index % 2 ? advisorUser : coordinator)));
      assert.equal(results.filter((response) => response.status === 201).length, 1);
      assert.equal(results.filter((response) => response.status === 409).length, 23);
      const saved = await read(fixture);
      assert.equal(saved.version, 3);
      assert.equal(saved.entries.length, 1);
      assert.equal(saved.registeredCreditHours, 2);
      const next = await offeredCourse(fixture.student);
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), courseOffering: String(next.offering._id), version: 3 })).status, 201);
      assert.equal((await read(fixture)).version, 4);
    });
    await check("parallel additions to eight different students preserve every identity and draft", async () => {
      const fixtures = await allSettledValues(Array.from({ length: 8 }, () => scenario()));
      assert.equal(new Set(fixtures.map((fixture) => fixture.student.studentId)).size, fixtures.length);
      const results = await allSettledValues(fixtures.map((fixture) => add(fixture)));
      assert.ok(results.every((response) => response.status === 201));
      for (const fixture of fixtures) {
        const saved = await read(fixture);
        assert.equal(String(saved.student), String(fixture.student._id));
        assert.equal(String(saved.academicTerm), String(term._id));
        assert.equal(saved.entries.length, 1);
        assert.equal(String(saved.entries[0].course), String(fixture.target.course._id));
        assert.equal(saved.version, 3);
      }
    });
    await check("existing group assignments, entry metadata and planned bachelor metadata survive addition", async () => {
      const fixture = await scenario({ hours: 4, student: { currentSemester: 7 } });
      Object.assign(fixture.schedule.entries[0], { lectureGroupNumber: 2, tutorialGroupNumber: 3, labGroupNumber: 4,
        addedThroughExtraHours: true, extraHoursRequest: id() });
      Object.assign(fixture.schedule, { bachelorProject: { season: "SPRING", addedBy: advisorUser._id,
        addedAt: new Date("2026-01-01T12:00:00Z"), offering: id(), offeringAddedBy: coordinator._id,
        offeringAddedAt: new Date("2026-01-02T12:00:00Z") }, reopenReason: "Existing reason",
        reopenedAt: new Date("2026-01-03T12:00:00Z"), readyForStudentReviewAt: new Date("2026-01-04T12:00:00Z") });
      await fixture.schedule.save();
      const before = await read(fixture);
      assert.equal((await add(fixture)).status, 201);
      const after = await read(fixture);
      assert.deepEqual(snapshot(after.entries.slice(0, -1)), snapshot(before.entries));
      for (const field of ["bachelorProject", "createdAt", "status", "scheduleType", "reopenReason", "reopenedAt", "readyForStudentReviewAt", "__v"]) {
        assert.deepEqual(snapshot(after[field] ?? null), snapshot(before[field] ?? null), field);
      }
      assert.equal(after.entries.at(-1).extraHoursRequest, undefined);
    });
    await check("STANDARD schedules remain unchanged and cannot receive advising selections", async () => {
      const fixture = await scenario();
      fixture.schedule.scheduleType = "STANDARD";
      fixture.schedule.standardScheduleTemplate = id();
      await fixture.schedule.save();
      const before = snapshot(await read(fixture));
      assert.equal((await add(fixture)).status, 409);
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("corrupt duplicate, missing, wrong-term and mismatched stored entries are rejected atomically", async () => {
      for (const change of ["duplicate", "missingCourse", "wrongOffering", "wrongTerm", "hours", "missingOffering"]) {
        const fixture = await scenario({ hours: 2 });
        const entry = fixture.schedule.entries[0];
        if (change === "duplicate") fixture.schedule.entries.push(entry.toObject());
        if (change === "missingCourse") entry.course = id();
        if (change === "missingOffering") entry.courseOffering = id();
        if (change === "wrongOffering") entry.courseOffering = fixture.target.offering._id;
        if (change === "hours") entry.creditHours = 1;
        if (change === "wrongTerm") {
          fixture.selectedCourses[0].offering.academicTerm = otherTerm._id;
          await fixture.selectedCourses[0].offering.save();
        }
        await fixture.schedule.save();
        const before = snapshot(await read(fixture));
        assert.equal((await add(fixture)).status, 409, change);
        assert.deepEqual(snapshot(await read(fixture)), before, change);
      }
    });
    await check("published curriculum, major, faculty and cohort changes are rechecked before saving", async () => {
      for (const change of ["faculty", "major", "cohort", "futureSemester", "groups", "instructors", "offeringTerm", "wrongHours"]) {
        const fixture = await scenario();
        if (change === "faculty") fixture.target.course.faculty = "OTHER";
        if (change === "major") fixture.target.course.majors = ["DMET"];
        if (change === "futureSemester") fixture.target.course.recommendedSemester = 6;
        if (change === "cohort") fixture.target.offering.eligibleGroups = [{ major: "DMET", semester: 5, studyGroup: "1" }];
        if (change === "groups") fixture.target.offering.groups = [];
        if (change === "instructors") fixture.target.offering.instructors = [];
        if (change === "offeringTerm") fixture.target.offering.academicTerm = otherTerm._id;
        if (change === "wrongHours") fixture.target.offering.groups[0].frequency = "BIWEEKLY";
        await fixture.target.course.save();
        await fixture.target.offering.save();
        const before = snapshot(await read(fixture));
        assert.equal((await add(fixture)).status, 409, change);
        assert.deepEqual(snapshot(await read(fixture)), before, change);
      }
    });
    await check("prerequisites require a valid pass in an earlier term and a valid history reference", async () => {
      for (const [status, grade, recordTerm, expected] of [["COMPLETED", "B", previousTerm, 201], ["FAILED", "D", previousTerm, 201],
        ["CURRENT", "A", previousTerm, 409], ["FAILED", "F", previousTerm, 409], ["DROPPED", "toString", previousTerm, 409],
        ["COMPLETED", "B", term, 409], ["COMPLETED", "B", otherTerm, 409]]) {
        const fixture = await scenario();
        const prerequisite = await offeredCourse(fixture.student);
        fixture.target.course.prerequisites = [prerequisite.course._id];
        await fixture.target.course.save();
        await record(fixture, prerequisite.course, { status, grade, academicTerm: recordTerm._id });
        assert.equal((await add(fixture)).status, expected, `${status}/${grade}/${recordTerm.academicYear}`);
        assert.equal((await read(fixture)).entries.length, expected === 201 ? 1 : 0);
      }
    });
    await check("unavailable mandatory offerings do not block other eligible courses", async () => {
      const fixture = await scenario();
      const mandatory = await offeredCourse(fixture.student, 2, {}, { publicationStatus: "UNPUBLISHED" });
      await record(fixture, mandatory.course, { status: "UNATTENDED", grade: "FA" });
      assert.equal((await add(fixture)).status, 201);
      assert.equal((await read(fixture)).entries.length, 1);
    });
    await check("all inactive settlements, wrong-student approvals and stale allowances cannot fund additions", async () => {
      for (const settlementStatus of ExtraHoursRequest.schema.path("settlementStatus").enumValues
        .filter((value) => !["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"].includes(value))) {
        const fixture = await scenario({ hours: 30 });
        await approval(fixture, { settlementStatus });
        const before = snapshot(await read(fixture));
        assert.equal((await add(fixture)).status, 409, settlementStatus);
        assert.deepEqual(snapshot(await read(fixture)), before);
      }
      const fixture = await scenario({ hours: 30 });
      const other = await scenario();
      await approval(fixture, { student: other.student._id });
      assert.equal((await add(fixture)).status, 409);
      const stale = await approval(fixture);
      stale.standardCreditHourAllowance = 28;
      await stale.save();
      assert.equal((await add(fixture)).status, 409);
    });
    await check("activated extra-hours additions link the exact approval and preserve existing entries", async () => {
      const fixture = await scenario({ hours: 30 });
      const grant = await approval(fixture);
      const before = snapshot((await read(fixture)).entries);
      assert.equal((await add(fixture)).status, 201);
      const saved = await read(fixture);
      assert.equal(saved.registeredCreditHours, 32);
      assert.deepEqual(snapshot(saved.entries.slice(0, -1)), before);
      assert.equal(String(saved.entries.at(-1).extraHoursRequest), String(grant._id));
      assert.equal(saved.entries.at(-1).addedThroughExtraHours, true);
      assert.equal((await ExtraHoursRequest.findById(grant._id).lean()).__v, (grant.__v || 0) + 1);
    });
    await check("a transactional write failure rolls back both the approval lock and draft before retry", async () => {
      const fixture = await scenario({ hours: 30 });
      const grant = await approval(fixture);
      const grantBefore = snapshot(await ExtraHoursRequest.findById(grant._id).lean());
      const draftBefore = snapshot(await read(fixture));
      const original = Schedule.findOneAndUpdate;
      const originalError = console.error;
      let locked = false;
      const originalApprovalUpdate = ExtraHoursRequest.findOneAndUpdate;
      try {
        ExtraHoursRequest.findOneAndUpdate = async (...args) => {
          const saved = await originalApprovalUpdate.apply(ExtraHoursRequest, args);
          locked = Boolean(saved);
          return saved;
        };
        Schedule.findOneAndUpdate = async (_filter, _update, options) => {
          assert.equal(locked, true, "Failure must occur after the approval write lock.");
          assert.ok(options.session, "The schedule write must use the approval transaction.");
          throw new Error("private transactional write failure");
        };
        console.error = () => {};
        const response = await add(fixture);
        assert.equal(response.status, 500);
        assert.deepEqual(response.data, { message: "Unable to add the course to the draft schedule." });
      } finally {
        Schedule.findOneAndUpdate = original;
        ExtraHoursRequest.findOneAndUpdate = originalApprovalUpdate;
        console.error = originalError;
      }
      assert.equal(locked, true);
      assert.deepEqual(snapshot(await read(fixture)), draftBefore);
      assert.deepEqual(snapshot(await ExtraHoursRequest.findById(grant._id).lean()), grantBefore);
      assert.equal((await add(fixture)).status, 201);
      assert.equal((await read(fixture)).registeredCreditHours, 32);
    });
    await check("revocation after eligibility reads is persisted and blocks the final approval lock", async () => {
      const fixture = await scenario({ hours: 30 });
      const grant = await approval(fixture);
      const before = snapshot(await read(fixture));
      const original = mongoose.startSession;
      let revoked = false;
      try {
        mongoose.startSession = async (...args) => {
          // addDraftCourse starts the session only after all eligibility reads.
          // Commit a revocation outside that transaction before its lock.
          const result = await ExtraHoursRequest.updateOne({ _id: grant._id },
            { $set: { requestStatus: "WITHDRAWN", withdrawnAt: new Date() } }, { runValidators: true });
          assert.equal(result.matchedCount, 1);
          revoked = true;
          return original.apply(mongoose, args);
        };
        const response = await add(fixture);
        assert.equal(response.status, 409);
        assert.match(response.data.message, /revoked/i);
      } finally { mongoose.startSession = original; }
      assert.equal(revoked, true);
      assert.equal((await ExtraHoursRequest.findById(grant._id).lean()).requestStatus, "WITHDRAWN");
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("persisted advising boundaries are inclusive and reject one millisecond outside the period", async () => {
      const { verifyAdvisingDeadline, getDeadlineStatus } = require("../../src/services/deadlineService");
      const persisted = await AcademicTerm.findById(term._id).lean();
      for (const referenceDate of [persisted.advisingStartDate, persisted.advisingDeadline]) {
        assert.equal(getDeadlineStatus(persisted, referenceDate).advising.isOpen, true);
        assert.equal(String((await verifyAdvisingDeadline(term._id, referenceDate))._id), String(term._id));
      }
      for (const referenceDate of [new Date(+persisted.advisingStartDate - 1), new Date(+persisted.advisingDeadline + 1)]) {
        assert.equal(getDeadlineStatus(persisted, referenceDate).advising.isOpen, false);
        await assert.rejects(verifyAdvisingDeadline(term._id, referenceDate), (error) => error.statusCode === 403);
      }
    });
    await check("the 34-hour absolute maximum permits an exact fit but rejects one hour more", async () => {
      for (const [targetHours, expected] of [[4, 201], [5, 409]]) {
        const fixture = await scenario({ hours: 30, targetHours });
        await approval(fixture, { requestedItems: [{ course: fixture.target.course._id, requestedHours: targetHours,
          pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: targetHours * 800 }],
          totalAllowedCreditHours: 34, eligibilitySnapshot: { graduatingWithinOneYear: true, maximumCreditHours: 34, eligible: true } });
        assert.equal((await add(fixture)).status, expected);
        assert.equal((await read(fixture)).registeredCreditHours, expected === 201 ? 34 : 30);
      }
    });
    await check("the bachelor project consumes the standard allowance only in its selected season", async () => {
      for (const [season, expected] of [["WINTER", 409], ["SPRING", 201]]) {
        const fixture = await scenario({ student: { currentSemester: 7 } });
        fixture.schedule.bachelorProject = { season, addedBy: advisorUser._id, addedAt: new Date() };
        await fixture.schedule.save();
        assert.equal((await add(fixture)).status, expected);
      }
      const fixture = await scenario({ student: { currentSemester: 7 } });
      fixture.schedule.bachelorProject = { season: "WINTER", addedBy: advisorUser._id, addedAt: new Date() };
      await fixture.schedule.save();
      await approval(fixture, { bachelorProjectCompanion: true, standardCreditHourAllowance: 0,
        totalAllowedCreditHours: 2, eligibilitySnapshot: { currentCreditHours: 0, resultingCreditHours: 2, maximumCreditHours: 34, eligible: true } });
      assert.equal((await add(fixture)).status, 201);
      assert.equal((await read(fixture)).entries[0].addedThroughExtraHours, true);
    });
    await check("bachelor companion categories and the two-core/two-humanities limits are enforced", async () => {
      for (const change of ["elective", "thirdCore", "thirdHumanities", "ordinaryApproval"]) {
        const fixture = await scenario({ hours: ["thirdCore", "thirdHumanities"].includes(change) ? 4 : 0,
          student: { currentSemester: 7 } });
        fixture.schedule.bachelorProject = { season: "WINTER", addedBy: advisorUser._id, addedAt: new Date() };
        if (change === "elective") { fixture.target.course.courseType = "ELECTIVE"; await fixture.target.course.save(); }
        if (["thirdCore", "thirdHumanities"].includes(change)) {
          // Split the existing four hours into two persisted companion courses.
          fixture.selectedCourses[0].course.creditHours = 2;
          fixture.selectedCourses[0].course.lectureHours = 2;
          await fixture.selectedCourses[0].course.save();
          fixture.selectedCourses[0].offering.groups.splice(1);
          await fixture.selectedCourses[0].offering.save();
          fixture.schedule.entries[0].creditHours = 2;
          const second = await offeredCourse(fixture.student);
          fixture.schedule.entries.push({ course: second.course._id, courseOffering: second.offering._id, creditHours: 2 });
          if (change === "thirdHumanities") {
            fixture.target.course.name = "Seminar target";
            fixture.selectedCourses[0].course.name = "Seminar first";
            second.course.name = "Seminar second";
            await fixture.target.course.save(); await fixture.selectedCourses[0].course.save(); await second.course.save();
          }
        }
        await fixture.schedule.save();
        await approval(fixture);
        const before = snapshot(await read(fixture));
        assert.equal((await add(fixture)).status, 409, change);
        assert.deepEqual(snapshot(await read(fixture)), before);
      }
    });
    await check("an activated bachelor approval permits exactly two core and two humanities courses", async () => {
      const fixture = await scenario({ student: { currentSemester: 7 } });
      fixture.schedule.bachelorProject = { season: "WINTER", addedBy: advisorUser._id, addedAt: new Date() };
      const companions = [await offeredCourse(fixture.student),
        await offeredCourse(fixture.student, 2, { name: "Seminar one" }),
        await offeredCourse(fixture.student, 2, { name: "Seminar two" })];
      fixture.schedule.entries = companions.map((selected) => ({ course: selected.course._id,
        courseOffering: selected.offering._id, creditHours: 2, addedThroughExtraHours: true }));
      fixture.schedule.registeredCreditHours = 6;
      await fixture.schedule.save();
      await approval(fixture, { bachelorProjectCompanion: true, standardCreditHourAllowance: 0,
        requestedItems: [...companions, fixture.target].map((selected) => ({ course: selected.course._id,
          requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 })),
        totalAllowedCreditHours: 8, eligibilitySnapshot: { currentCreditHours: 6, resultingCreditHours: 8, maximumCreditHours: 34, eligible: true } });
      assert.equal((await add(fixture)).status, 201);
      assert.equal((await read(fixture)).registeredCreditHours, 8);
      const fifth = await offeredCourse(fixture.student);
      const before = snapshot(await read(fixture));
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), courseOffering: String(fifth.offering._id), version: 3 })).status, 409);
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("CAS misses return a conflict without a write and allow a safe retry", async () => {
      const fixture = await scenario();
      const original = Schedule.findOneAndUpdate;
      const before = snapshot(await read(fixture));
      try {
        Schedule.findOneAndUpdate = async () => null;
        assert.equal((await add(fixture)).status, 409);
        assert.deepEqual(snapshot(await read(fixture)), before);
      } finally { Schedule.findOneAndUpdate = original; }
      assert.equal((await add(fixture)).status, 201);
    });
    await check("the largest safe draft version is reached once and cannot overflow", async () => {
      const fixture = await scenario();
      fixture.schedule.version = Number.MAX_SAFE_INTEGER - 1;
      await fixture.schedule.save();
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), version: Number.MAX_SAFE_INTEGER - 1 })).status, 201);
      const saved = await read(fixture);
      assert.equal(saved.version, Number.MAX_SAFE_INTEGER);
      assert.equal(Number.isSafeInteger(saved.version), true);
      const next = await offeredCourse(fixture.student);
      const before = snapshot(await read(fixture));
      assert.equal((await add(fixture, coordinator, { ...bodyFor(fixture), courseOffering: String(next.offering._id),
        version: Number.MAX_SAFE_INTEGER })).status, 409);
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("lost successful write acknowledgements are recovered through conflict and persisted reload", async () => {
      const fixture = await scenario();
      const original = Schedule.findOneAndUpdate;
      const originalError = console.error;
      try {
        Schedule.findOneAndUpdate = async (...args) => { await original.apply(Schedule, args); throw new Error("private acknowledgement failure"); };
        console.error = () => {};
        const response = await add(fixture);
        assert.equal(response.status, 500);
        assert.equal(response.data.message, "Unable to add the course to the draft schedule.");
      } finally { Schedule.findOneAndUpdate = original; console.error = originalError; }
      assert.equal((await add(fixture)).status, 409);
      const saved = await read(fixture);
      assert.equal(saved.version, 3);
      assert.equal(saved.entries.length, 1);
    });
    await check("private read failures do not expose internals or partially change a draft", async () => {
      const fixture = await scenario();
      const original = CourseOffering.find;
      const originalError = console.error;
      const before = snapshot(await read(fixture));
      try {
        CourseOffering.find = () => { throw new Error("private database details"); };
        console.error = () => {};
        const response = await add(fixture);
        assert.equal(response.status, 500);
        assert.deepEqual(response.data, { message: "Unable to add the course to the draft schedule." });
      } finally { CourseOffering.find = original; console.error = originalError; }
      assert.deepEqual(snapshot(await read(fixture)), before);
    });
    await check("ordinary additions preserve every non-schedule collection and unrelated schedules", async () => {
      const fixture = await scenario();
      const unrelated = await scenario({ hours: 4 });
      const models = Object.values(mongoose.models).filter((model) => model !== Schedule);
      const before = await allSettledValues(models.map((model) => model.find({}).sort({ _id: 1 }).lean().then(snapshot)));
      const unrelatedBefore = snapshot(await read(unrelated));
      assert.equal((await add(fixture)).status, 201);
      const after = await allSettledValues(models.map((model) => model.find({}).sort({ _id: 1 }).lean().then(snapshot)));
      assert.deepEqual(after, before);
      assert.deepEqual(snapshot(await read(unrelated)), unrelatedBefore);
    });
    await check("Mongoose rejects invalid proposed documents without weakening schedule constraints", async () => {
      const fixture = await scenario();
      for (const input of [{ version: 0 }, { registeredCreditHours: -1 }, { status: "INVALID" },
        { standardScheduleTemplate: id() }, { entries: [{ course: id(), creditHours: 2 }] },
        { entries: [{ course: id(), courseOffering: id(), creditHours: -1 }] }]) {
        await assert.rejects(new Schedule({ ...fixture.schedule.toObject(), ...input }).validate(), { name: "ValidationError" });
      }
      assert.equal((await read(fixture)).version, 2);
    });
    if (integration) {
      await check("real unique indexes and update validators protect persisted schedule relationships", async () => {
        const fixture = await scenario();
        const indexes = await Schedule.collection.indexes();
        assert.ok(indexes.some((index) => index.unique && index.key.student === 1 && index.key.academicTerm === 1));
        await assert.rejects(save(Schedule, { student: fixture.student._id, academicTerm: term._id,
          scheduleType: "ADVISING", status: "DRAFT" }), (error) => error.code === 11000);
        const before = snapshot(await read(fixture));
        for (const update of [{ $set: { version: 0 } }, { $set: { registeredCreditHours: -1 } },
          { $set: { entries: [{ course: fixture.target.course._id, courseOffering: fixture.target.offering._id, creditHours: -2 }] } }]) {
          await assert.rejects(Schedule.findOneAndUpdate({ _id: fixture.schedule._id }, update, { new: true, runValidators: true }), { name: "ValidationError" });
        }
        assert.deepEqual(snapshot(await read(fixture)), before);
      });
    }
    await check("Req 72 authorizes only active Advisors and Coordinators and validates removal input", async () => {
      const fixture = await scenario({ hours: 2 });
      const courseId = String(fixture.selectedCourses[0].course._id);
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [administrator, 403], [inactive, 403], [removedUser, 403],
        [{ _id: administrator._id, role: "COORDINATOR" }, 401], [{ _id: id(), role: "COORDINATOR" }, 401]]) {
        assert.equal((await remove(fixture, courseId, actor)).status, status);
      }
      for (const body of [{}, { academicTerm: String(term._id) }, { ...removeBodyFor(fixture), version: "2" },
        { ...removeBodyFor(fixture), version: 0 }, { ...removeBodyFor(fixture), unexpected: true }]) {
        assert.equal((await remove(fixture, courseId, coordinator, body)).status, 400);
      }
      assert.equal((await remove(fixture, "invalid")).status, 400);
      assert.equal((await read(fixture)).entries.length, 1);
    });
    await check("Req 72 removes only the selected non-mandatory entry, recalculates hours and advances the version", async () => {
      for (const actor of [advisorUser, coordinator]) {
        const fixture = await scenario({ hours: 10 });
        const before = await read(fixture);
        const removed = fixture.selectedCourses[0];
        const response = await remove(fixture, String(removed.course._id), actor);
        assert.equal(response.status, 200);
        const saved = await read(fixture);
        assert.equal(saved.entries.length, before.entries.length - 1);
        assert.equal(saved.entries.some((entry) => String(entry.course) === String(removed.course._id)), false);
        assert.equal(saved.registeredCreditHours, 2);
        assert.equal(saved.version, 3);
        assert.equal(String(saved.lastUpdatedBy), String(actor._id));
        assert.equal(response.data.draft.version, 3);
        assert.deepEqual(response.data.draft.courseIds, [String(fixture.selectedCourses[1].course._id)]);
      }
    });
    await check("Req 72 rejects mandatory, absent, stale and locked draft removals without changing entries", async () => {
      const mandatory = await scenario({ pendingRemoval: true });
      mandatory.schedule.entries[0].isMandatory = false;
      await mandatory.schedule.save();
      const mandatoryBefore = snapshot(await read(mandatory));
      assert.equal((await remove(mandatory, String(mandatory.mandatoryCourse._id))).status, 409);
      assert.deepEqual(snapshot(await read(mandatory)), mandatoryBefore);

      const absent = await scenario();
      assert.equal((await remove(absent, String(absent.target.course._id))).status, 404);
      assert.equal((await read(absent)).version, 2);

      const stale = await scenario({ hours: 2 });
      assert.equal((await remove(stale, String(stale.selectedCourses[0].course._id), coordinator,
        removeBodyFor(stale, 1))).status, 409);
      assert.equal((await read(stale)).version, 2);

      const locked = await scenario({ hours: 2 });
      locked.schedule.status = "READY_FOR_STUDENT_REVIEW";
      await locked.schedule.save();
      assert.equal((await remove(locked, String(locked.selectedCourses[0].course._id))).status, 409);
      assert.equal((await read(locked)).version, 2);
    });
    await check("Req 72 prevents duplicate and concurrent removals from overwriting newer draft state", async () => {
      const fixture = await scenario({ hours: 10 });
      const courseId = String(fixture.selectedCourses[0].course._id);
      const results = await Promise.all([
        remove(fixture, courseId),
        remove(fixture, courseId),
      ]);
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
      const saved = await read(fixture);
      assert.equal(saved.entries.length, 1);
      assert.equal(saved.registeredCreditHours, 2);
      assert.equal(saved.version, 3);
    });
    };
    if (uiOnly) console.log("Browser-only mode: backend checks are not executed; real fixtures, API and database cleanup remain enabled.");
    else await runBackendChecks();
    if (process.argv.includes("--ui") || uiOnly) {
      const { runAdvisingCourseAdditionUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteAdvisingCourseAddition.mjs")));
      await runAdvisingCourseAdditionUi({ baseUrl, coordinator, advisorUser, administrator, scenario, offeredCourse, token, term, otherTerm, check });
    }
    console.log(`${passed} course-edit checks passed (${uiOnly ? "browser-only; " : ""}requirements 71-72; ${integration ? "isolated MongoDB" : "controlled models"}).`);
  } catch (error) { primaryError = error; }
  finally {
    const cleanupErrors = [];
    try {
      if (server) await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeIdleConnections?.();
      });
    } catch (error) { cleanupErrors.push(error); }
    try { if (restoreUpdate) restoreUpdate(); if (restore) restore(); }
    catch (error) { cleanupErrors.push(error); }
    try { if (integration) await cleanupOwnedDatabase(ownership); }
    catch (error) { cleanupErrors.push(error); }
    finally {
      try { await mongoose.disconnect(); } catch (error) { cleanupErrors.push(error); }
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
    if (primaryError && !cleanupErrors.length) throw primaryError;
    if (primaryError || cleanupErrors.length) {
      throw new AggregateError([...(primaryError ? [primaryError] : []), ...cleanupErrors], "Requirement 71 test or cleanup failed.");
    }
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
