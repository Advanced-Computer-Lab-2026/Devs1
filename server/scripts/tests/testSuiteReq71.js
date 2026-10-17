#!/usr/bin/env node
// Requirement 71: node scripts/tests/testSuiteReq71.js [--ui] [--integration].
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
  const databaseName = `devs1_r71_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const originalSecret = process.env.JWT_SECRET;
  let restore;
  let restoreUpdate;
  let server;
  let failUpdate = false;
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
          await document.save();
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
      const course = await save(Course, { code: `TEST ${nextCourse}`, name: `Sample Course ${nextCourse}`,
        creditHours: hours, lectureHours: hours, courseType: "CORE", faculty: student.faculty, majors: ["CS"],
        recommendedSemester: student.currentSemester, offeringSeasons: ["WINTER"], ...input });
      const groups = Array.from({ length: Math.ceil(hours / 2) }, (_, index) => ({
        type: "LECTURE", major: "CS", groupNumber: 1, day: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY"][index],
        frequency: hours % 2 && index === Math.ceil(hours / 2) - 1 ? "BIWEEKLY" : "WEEKLY",
        startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, assignedStudentCount: 0,
      }));
      const offering = await save(CourseOffering, { course: course._id, academicTerm: term._id, publicationStatus: "PUBLISHED",
        instructors: [{ fullName: "Dr. Sample Instructor", email: "sample.instructor@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups: [{ major: "CS", semester: student.currentSemester, studyGroup: "1" }], groups, ...offeringInput });
      return { course, offering };
    };
    let nextStudent = 71000;
    const scenario = async ({ draft = true, student: studentInput = {}, hours = 0, targetHours = 2,
      term: selectedTerm = term, pendingRemoval = false } = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT");
      const student = await save(Student, { user: user._id, studentId: `90-${nextStudent}`, faculty: `ADDITION_${nextStudent}`,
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
      return save(ExtraHoursRequest, { student: fixture.student._id, requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems: [{ course: fixture.target.course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
        totalRequestedHours: 2, standardCreditHourAllowance: standard, totalAllowedCreditHours: standard + 2, totalCost: 1600,
        eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false, graduatingWithinOneYear: false,
          currentCreditHours: standard, resultingCreditHours: standard + 2, maximumCreditHours: standard + 3, eligible: true },
        decisionStatus: "APPROVED", decidedBy: coordinator._id, decidedAt: new Date(), settlementStatus: "PAID", ...input });
    };
    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(require("cors")());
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
    const bodyFor = (fixture) => ({ academicTerm: String(term._id), courseOffering: String(fixture.target.offering._id), version: 2 });
    const add = (fixture, actor = coordinator, body = bodyFor(fixture)) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses`, actor, body);
    const removeBodyFor = (fixture, version = fixture.schedule.version) =>
      ({ academicTerm: String(fixture.schedule.academicTerm), version });
    const remove = (fixture, courseId, actor = coordinator, body = removeBodyFor(fixture)) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses/${courseId}`,
        actor, body, "DELETE");
    const read = (fixture) => Schedule.findById(fixture.schedule._id).lean();

    await check("only active persisted advising staff can add courses", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [administrator, 403], [inactive, 403], [removedUser, 403],
        [{ _id: administrator._id, role: "COORDINATOR" }, 403], [{ _id: id(), role: "COORDINATOR" }, 403]]) {
        assert.equal((await add(fixture, actor)).status, status);
      }
      assert.equal((await read(fixture)).entries.length, 0);
    });
    await check("Joi rejects invalid identifiers, versions, nested input and server-owned fields", async () => {
      const fixture = await scenario();
      for (const body of [{}, { ...bodyFor(fixture), academicTerm: null }, { ...bodyFor(fixture), courseOffering: "bad" },
        { ...bodyFor(fixture), version: 0 }, { ...bodyFor(fixture), version: "2" }, { ...bodyFor(fixture), version: 1.5 },
        { ...bodyFor(fixture), courseOffering: {} }, { ...bodyFor(fixture), creditHours: 0 },
        { ...bodyFor(fixture), isMandatory: true }, { ...bodyFor(fixture), lectureGroupNumber: 1 },
        { ...bodyFor(fixture), entries: [] }]) assert.equal((await add(fixture, coordinator, body)).status, 400);
      assert.equal((await request(`/api/advising-students/bad/draft-schedule/courses`, coordinator, bodyFor(fixture))).status, 400);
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
      for (const status of ["READY_FOR_STUDENT_REVIEW", "PROCESSED", "REOPENED", "PENDING_APPROVAL"]) {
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
    await check("Req 72 authorizes only active Advisors and Coordinators and validates removal input", async () => {
      const fixture = await scenario({ hours: 2 });
      const courseId = String(fixture.selectedCourses[0].course._id);
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [administrator, 403], [inactive, 403], [removedUser, 403],
        [{ _id: administrator._id, role: "COORDINATOR" }, 403], [{ _id: id(), role: "COORDINATOR" }, 403]]) {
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
    if (process.argv.includes("--ui")) {
      const { runAdvisingCourseAdditionUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteAdvisingCourseAddition.mjs")));
      await runAdvisingCourseAdditionUi({ baseUrl, coordinator, advisorUser, administrator, scenario, offeredCourse, token, term, otherTerm, check });
    }
    console.log(`${passed} course-edit checks passed (requirements 71-72; ${integration ? "isolated MongoDB" : "controlled models"}).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (restoreUpdate) restoreUpdate();
    if (restore) restore();
    try {
      if (integration && mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName &&
          /^devs1_r71_test_[a-f0-9]{20}$/.test(databaseName)) {
        const cleanupResults = await Promise.all(
          Object.values(mongoose.models).map((model) => model.deleteMany({}))
        );
        const deleted = cleanupResults.reduce((total, result) => total + result.deletedCount, 0);
        const remainingCounts = await Promise.all(
          Object.values(mongoose.models).map((model) => model.countDocuments({}))
        );
        const remaining = remainingCounts.reduce((total, count) => total + count, 0);
        if (remaining) throw new Error(`Isolated test database cleanup incomplete: ${remaining} documents remain.`);
        console.log(`Cleaned ${deleted} documents and verified none remain in isolated test database: ${databaseName}`);
      }
    } finally {
      await mongoose.disconnect();
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
