#!/usr/bin/env node
// Requirement 63: node scripts/tests/testSuiteReq63.js
// Runs against a unique, temporary MongoDB database (TEST_MONGODB_URI or the
// configured URI with a different database name), because extra-hours
// selections use real transactions. The application database is never read,
// seeded or cleared; the temporary collections are dropped when the suite ends.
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
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Schedule = require("../../src/models/Schedule");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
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
  const databaseName = `devs1_r63_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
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
      return save(User, { username: `sample-mandatory-${nextUser}`, fullName: `Sample User ${nextUser}`,
        email: `mandatory.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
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

    let nextCourse = 630;
    const course = (student, hours, input = {}) => {
      nextCourse += 1;
      return save(Course, { code: `TEST ${nextCourse}`, name: `Sample Course ${nextCourse}`,
        creditHours: hours, lectureHours: hours, courseType: "CORE", faculty: student.faculty, majors: ["CS"],
        recommendedSemester: student.currentSemester, offeringSeasons: ["WINTER"], ...input });
    };
    // A published offering that passes the curriculum checks: one lecture
    // group with one slot for every two lecture hours.
    const offeredCourse = async (student, hours = 2, input = {}, offeringInput = {}) => {
      const created = await course(student, hours, input);
      const groups = Array.from({ length: Math.ceil(hours / 2) }, (_, index) => ({
        type: "LECTURE", major: "CS", groupNumber: 1, day: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY"][index],
        frequency: hours % 2 && index === Math.ceil(hours / 2) - 1 ? "BIWEEKLY" : "WEEKLY",
        startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, assignedStudentCount: 0,
      }));
      const offering = await save(CourseOffering, { course: created._id, academicTerm: term._id, publicationStatus: "PUBLISHED",
        instructors: [{ fullName: "Dr. Sample Instructor", email: "sample.instructor@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups: [{ major: "CS", semester: student.currentSemester, studyGroup: "1" }], groups, ...offeringInput });
      return { course: created, offering };
    };
    const record = (student, recordedCourse, input = {}) => save(AcademicRecord, { student: student._id,
      course: recordedCourse._id, academicTerm: previousTerm._id, status: "COMPLETED", grade: "B",
      creditHours: recordedCourse.creditHours, ...input });

    let nextStudent = 63000;
    // A semester-5 CS student whose transcript GPA stays in good standing
    // (30-hour allowance) unless `probation` leaves only failed grades.
    const scenario = async ({ draft = true, student: studentInput = {}, hours = 0, mandatoryHours = 2,
      probation = false, schedule: scheduleInput = {} } = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT");
      const student = await save(Student, { user: user._id, studentId: `90-${nextStudent}`, faculty: `MANDATORY_${nextStudent}`,
        studentType: "ADVISING", major: "CS", currentSemester: 5, gpa: 2,
        academicStanding: "GOOD_ACADEMIC_STANDING", ...studentInput });
      if (!probation) await record(student, await course(student, 8), { grade: "A+" });
      const mandatory = await offeredCourse(student, mandatoryHours);
      await record(student, mandatory.course, { status: "FAILED", grade: "F" });
      const other = await offeredCourse(student, 2);
      const entries = [];
      let remaining = hours;
      while (remaining > 0) {
        const selected = await offeredCourse(student, Math.min(remaining, 8));
        entries.push({ course: selected.course._id, courseOffering: selected.offering._id,
          creditHours: selected.course.creditHours, isMandatory: false });
        remaining -= selected.course.creditHours;
      }
      const schedule = draft ? await save(Schedule, { student: student._id, academicTerm: term._id,
        scheduleType: "ADVISING", status: "DRAFT", version: 2,
        registeredCreditHours: entries.reduce((total, entry) => total + entry.creditHours, 0), entries, ...scheduleInput }) : null;
      return { user, student, mandatory, other, schedule };
    };
    // A settled, Coordinator-approved extra-hours request that the model and
    // the activation rules accept for a 30-hour allowance.
    const approval = (fixture, approvedCourse, { hours = 2, category = "NEW_COURSE", ...input } = {}) => {
      const price = category === "REPEATED_COURSE" ? 1000 : 800;
      return save(ExtraHoursRequest, { student: fixture.student._id, requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems: [{ course: approvedCourse._id, requestedHours: hours, pricingCategory: category,
          pricePerHour: price, subtotal: hours * price }],
        totalRequestedHours: hours, standardCreditHourAllowance: 30, totalAllowedCreditHours: 30 + hours,
        totalCost: hours * price,
        eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false, graduatingWithinOneYear: false,
          currentCreditHours: 30, resultingCreditHours: 30 + hours, maximumCreditHours: 33, eligible: true },
        decisionStatus: "APPROVED", decidedBy: coordinator._id, decidedAt: new Date(), settlementStatus: "PAID", ...input });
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
    const bodyFor = (offering, version = 2) => ({ academicTerm: String(term._id), courseOffering: String(offering._id), version });
    const addMandatory = (fixture, actor = coordinator, body = bodyFor(fixture.mandatory.offering)) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/mandatory-courses`, actor, body);
    const addOther = (fixture, body = bodyFor(fixture.other.offering)) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses`, coordinator, body);
    const eligible = (fixture, actor = coordinator) =>
      request(`/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${term._id}`, actor);
    const read = (fixture) => Schedule.findById(fixture.schedule._id).lean();

    await check("the eligible-courses view lists mandatory courses with their availability for the term", async () => {
      const fixture = await scenario();
      const notOffered = await course(fixture.student, 2);
      await record(fixture.student, notOffered, { status: "UNATTENDED", grade: "FA" });
      const repeating = await offeredCourse(fixture.student);
      await record(fixture.student, repeating.course, { status: "FAILED", grade: "F" });
      await record(fixture.student, repeating.course, { status: "CURRENT", grade: undefined, academicTerm: term._id });
      const removed = await offeredCourse(fixture.student);
      await record(fixture.student, removed.course, { status: "FAILED", grade: "F" });
      await save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: removed.course._id, advisor: advisor._id,
        reasonType: "MAKEUP_ELIGIBILITY", reason: "Makeup eligibility confirmed.", status: "APPROVED",
        responseNote: "Confirmed.", decidedBy: coordinator._id, decidedAt: new Date() });

      const response = await eligible(fixture);
      assert.equal(response.status, 200);
      const byCode = new Map(response.data.mandatoryCourses.map((item) => [item.code, item]));
      assert.deepEqual([...byCode.keys()].sort(), [fixture.mandatory.course.code, notOffered.code, repeating.course.code].sort());
      assert.deepEqual(byCode.get(fixture.mandatory.course.code), {
        courseId: String(fixture.mandatory.course._id), courseOfferingId: String(fixture.mandatory.offering._id),
        code: fixture.mandatory.course.code, name: fixture.mandatory.course.name, courseType: "CORE", creditHours: 2,
        reasons: ["FAILED"], removalPending: false, inDraft: false, selectable: true, unavailableReason: "",
      });
      assert.equal(byCode.get(notOffered.code).selectable, false);
      assert.equal(byCode.get(notOffered.code).courseOfferingId, null);
      assert.match(byCode.get(notOffered.code).unavailableReason, /No published offering/);
      assert.equal(byCode.get(repeating.course.code).selectable, false);
      assert.match(byCode.get(repeating.course.code).unavailableReason, /current registration/);
      // Mandatory courses stay out of the other-course list (requirement 70),
      // and remain repeated-course extra-hours options (requirement 83).
      assert.equal(response.data.courses.some((item) => item.courseId === String(fixture.mandatory.course._id)), false);
      assert.ok(response.data.courses.some((item) => item.courseId === String(fixture.other.course._id)));
      assert.equal(response.data.extraHours.options.find((item) => item.courseId === String(fixture.mandatory.course._id))
        ?.pricingCategory, "REPEATED_COURSE");
    });

    await check("only active persisted Advisors and Coordinators can select mandatory courses", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [administrator, 403], [inactive, 403], [removedUser, 403],
        [{ _id: administrator._id, role: "COORDINATOR" }, 403], [{ _id: id(), role: "COORDINATOR" }, 403]]) {
        assert.equal((await addMandatory(fixture, actor)).status, status);
      }
      assert.equal((await read(fixture)).entries.length, 0);
    });

    await check("Joi rejects invalid identifiers, versions and client-owned schedule fields", async () => {
      const fixture = await scenario();
      const valid = bodyFor(fixture.mandatory.offering);
      for (const body of [{}, { ...valid, academicTerm: null }, { ...valid, courseOffering: "bad" }, { ...valid, courseOffering: {} },
        { ...valid, version: 0 }, { ...valid, version: "2" }, { ...valid, version: 1.5 }, { ...valid, isMandatory: true },
        { ...valid, creditHours: 2 }, { ...valid, entries: [] }]) {
        assert.equal((await addMandatory(fixture, coordinator, body)).status, 400);
      }
      assert.equal((await request("/api/advising-students/bad/draft-schedule/mandatory-courses", coordinator, valid)).status, 400);
      assert.equal((await read(fixture)).version, 2);
    });

    await check("both staff roles add a mandatory course with server-owned hours and flags", async () => {
      for (const actor of [advisorUser, coordinator]) {
        const fixture = await scenario({ hours: 4, mandatoryHours: 6 });
        const before = await read(fixture);
        const offeringsBefore = snapshot(await CourseOffering.find({ academicTerm: term._id }).lean());
        const response = await addMandatory(fixture, actor);
        assert.equal(response.status, 201);
        assert.equal(response.data.message, "Mandatory course added to the draft schedule.");
        const saved = await read(fixture);
        assert.deepEqual(snapshot(saved.entries.slice(0, -1)), snapshot(before.entries));
        const entry = saved.entries.at(-1);
        assert.equal(String(entry.course), String(fixture.mandatory.course._id));
        assert.equal(String(entry.courseOffering), String(fixture.mandatory.offering._id));
        assert.equal(entry.isMandatory, true);
        assert.equal(entry.addedThroughExtraHours, false);
        assert.equal(entry.creditHours, 6);
        assert.equal(saved.registeredCreditHours, 10);
        assert.equal(saved.version, 3);
        assert.equal(String(saved.lastUpdatedBy), String(actor._id));
        assert.equal(response.data.draft.version, 3);
        assert.ok(response.data.draft.courseIds.includes(String(fixture.mandatory.course._id)));
        assert.deepEqual(snapshot(await CourseOffering.find({ academicTerm: term._id }).lean()), offeringsBefore);
        const view = await eligible(fixture);
        assert.equal(view.data.mandatoryCourses[0].inDraft, true);
        assert.equal(view.data.selectedCourses.find((item) => item.courseId === String(fixture.mandatory.course._id)).isMandatory, true);
      }
    });

    await check("only a selectable mandatory course of this student and term is accepted", async () => {
      const cases = {
        "a non-mandatory eligible course": async (fixture) => fixture.other.offering,
        "an approved removal": async (fixture) => {
          await save(MandatoryCourseRemovalRequest, { student: fixture.student._id, course: fixture.mandatory.course._id,
            advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "Makeup eligibility confirmed.", status: "APPROVED",
            responseNote: "Confirmed.", decidedBy: coordinator._id, decidedAt: new Date() });
          return fixture.mandatory.offering;
        },
        "a course passed since": async (fixture) => {
          await record(fixture.student, fixture.mandatory.course, { attemptType: "FIRST_MAKEUP" });
          return fixture.mandatory.offering;
        },
        "an unpublished offering": async (fixture) => {
          fixture.mandatory.offering.publicationStatus = "DRAFT";
          await fixture.mandatory.offering.save();
          return fixture.mandatory.offering;
        },
        "another major's cohort": async (fixture) => {
          await CourseOffering.updateOne({ _id: fixture.mandatory.offering._id },
            { $set: { "eligibleGroups.0.major": "DMET", "groups.0.major": "DMET" } });
          return fixture.mandatory.offering;
        },
        "a course in the current registration": async (fixture) => {
          await record(fixture.student, fixture.mandatory.course, { status: "CURRENT", grade: undefined, academicTerm: term._id });
          return fixture.mandatory.offering;
        },
        "another term's offering": async (fixture) => {
          const elsewhere = await save(CourseOffering, { ...snapshot(fixture.mandatory.offering.toObject()), _id: id(),
            academicTerm: otherTerm._id });
          return elsewhere;
        },
        "a missing offering": async () => ({ _id: id() }),
      };
      for (const [name, prepare] of Object.entries(cases)) {
        const fixture = await scenario();
        const offering = await prepare(fixture);
        const response = await addMandatory(fixture, coordinator, bodyFor(offering));
        assert.equal(response.status, 409, name);
        assert.equal((await read(fixture)).entries.length, 0, name);
      }
    });

    await check("mandatory courses are selected before other courses", async () => {
      const fixture = await scenario();
      const blocked = await addOther(fixture);
      assert.equal(blocked.status, 409);
      assert.equal(blocked.data.message, "Select all mandatory courses before adding non-mandatory courses.");
      assert.equal((await addMandatory(fixture)).status, 201);
      assert.equal((await addOther(fixture, bodyFor(fixture.other.offering, 3))).status, 201);
      const saved = await read(fixture);
      assert.deepEqual(saved.entries.map((entry) => entry.isMandatory), [true, false]);
      assert.equal(saved.registeredCreditHours, 4);

      // A mandatory course with no offering this term cannot be selected, so
      // it does not block the other courses.
      const unavailable = await scenario();
      unavailable.mandatory.offering.publicationStatus = "DRAFT";
      await unavailable.mandatory.offering.save();
      assert.equal((await addOther(unavailable)).status, 201);

      // A pending removal leaves the course mandatory until it is decided.
      const pending = await scenario();
      await save(MandatoryCourseRemovalRequest, { student: pending.student._id, course: pending.mandatory.course._id,
        advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY", reason: "Makeup eligibility needs review." });
      assert.equal((await addOther(pending)).status, 409);
      assert.equal((await addMandatory(pending)).status, 201);
    });

    await check("mandatory courses consume the allowance; further courses need activated extra hours", async () => {
      // 24 selected + 6 mandatory hours use the whole 30-hour allowance.
      const full = await scenario({ hours: 24, mandatoryHours: 6 });
      assert.equal((await addMandatory(full)).status, 201);
      assert.equal((await read(full)).registeredCreditHours, 30);
      const blocked = await addOther(full, bodyFor(full.other.offering, 3));
      assert.equal(blocked.status, 409);
      assert.match(blocked.data.message, /extra-hours approval/);
      await approval(full, full.other.course);
      const approved = await addOther(full, bodyFor(full.other.offering, 3));
      assert.equal(approved.status, 201);
      const saved = await read(full);
      assert.equal(saved.registeredCreditHours, 32);
      assert.equal(saved.entries.at(-1).addedThroughExtraHours, true);

      // A mandatory course beyond the allowance needs its own approval,
      // priced as a repeated course.
      const beyond = await scenario({ hours: 28, mandatoryHours: 4 });
      assert.equal((await addMandatory(beyond)).status, 409);
      assert.equal((await read(beyond)).version, 2);
      const repeatedGrant = await approval(beyond, beyond.mandatory.course, { category: "REPEATED_COURSE" });
      assert.equal((await addMandatory(beyond)).status, 201);
      const beyondSaved = await read(beyond);
      assert.equal(beyondSaved.registeredCreditHours, 32);
      assert.equal(beyondSaved.entries.at(-1).isMandatory, true);
      assert.equal(beyondSaved.entries.at(-1).addedThroughExtraHours, true);
      assert.equal(String(beyondSaved.entries.at(-1).extraHoursRequest), String(repeatedGrant._id));

      // Probation: 25% fewer hours (30 -> 23) and no approval can raise it.
      const exact = await scenario({ probation: true, hours: 17, mandatoryHours: 6 });
      assert.equal((await addMandatory(exact)).status, 201);
      const probationOver = await scenario({ probation: true, hours: 18, mandatoryHours: 6 });
      assert.equal((await addMandatory(probationOver)).status, 409);
      assert.equal((await read(probationOver)).entries.length, 3);
    });

    await check("duplicate, stale and concurrent selections cannot change the draft twice", async () => {
      const fixture = await scenario();
      assert.equal((await addMandatory(fixture)).status, 201);
      const before = snapshot(await read(fixture));
      assert.equal((await addMandatory(fixture)).status, 409);
      const duplicate = await addMandatory(fixture, coordinator, bodyFor(fixture.mandatory.offering, 3));
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.data.message, "This course is already in the draft schedule.");
      assert.deepEqual(snapshot(await read(fixture)), before);

      const concurrent = await scenario();
      const second = await offeredCourse(concurrent.student);
      await record(concurrent.student, second.course, { status: "FAILED", grade: "F" });
      const results = await Promise.all([addMandatory(concurrent),
        addMandatory(concurrent, advisorUser, bodyFor(second.offering))]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      const saved = await read(concurrent);
      assert.equal(saved.entries.length, 1);
      assert.equal(saved.version, 3);
    });

    await check("missing, locked, inactive and closed-period drafts reject mandatory selection", async () => {
      assert.equal((await addMandatory(await scenario({ draft: false }))).status, 409);
      for (const status of ["READY_FOR_STUDENT_REVIEW", "PROCESSED", "REOPENED"]) {
        const fixture = await scenario({ schedule: { status } });
        assert.equal((await addMandatory(fixture)).status, 409);
        assert.equal((await read(fixture)).version, 2);
      }
      const inactiveAccount = await scenario();
      inactiveAccount.user.accountStatus = "INACTIVE";
      await inactiveAccount.user.save();
      assert.equal((await addMandatory(inactiveAccount)).status, 409);
      const early = await scenario({ student: { currentSemester: 2 } });
      assert.equal((await addMandatory(early)).status, 409);

      const fixture = await scenario();
      const start = term.advisingStartDate;
      const end = term.advisingDeadline;
      try {
        term.advisingDeadline = new Date(Date.now() - day);
        await term.save();
        assert.equal((await addMandatory(fixture)).status, 409);
        term.advisingDeadline = end;
        term.advisingStartDate = new Date(Date.now() + day);
        await term.save();
        assert.equal((await addMandatory(fixture)).status, 409);
      } finally { term.advisingStartDate = start; term.advisingDeadline = end; await term.save(); }
      assert.equal((await read(fixture)).entries.length, 0);
    });

    await check("a selected mandatory course stays protected, and an approved removal still takes it off", async () => {
      const fixture = await scenario({ hours: 4 });
      const removal = await save(MandatoryCourseRemovalRequest, { student: fixture.student._id,
        course: fixture.mandatory.course._id, advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY",
        reason: "Makeup eligibility needs review." });
      assert.equal((await addMandatory(fixture)).status, 201);
      const removeAttempt = await request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses/${fixture.mandatory.course._id}`,
        coordinator, { academicTerm: String(term._id), version: 3 }, "DELETE");
      assert.equal(removeAttempt.status, 409);
      assert.equal((await read(fixture)).entries.length, 2);

      const decision = await request(`/api/coordinator/mandatory-course-removal-requests/${removal._id}/decision`,
        coordinator, { status: "APPROVED", responseNote: "Makeup eligibility confirmed." }, "PATCH");
      assert.equal(decision.status, 200);
      const saved = await read(fixture);
      assert.equal(saved.entries.some((entry) => String(entry.course) === String(fixture.mandatory.course._id)), false);
      assert.equal(saved.registeredCreditHours, 4);
    });

    await check("with the bachelor project, only core and humanities mandatory courses can be selected", async () => {
      const bachelorProject = { season: term.season, addedBy: coordinator._id, addedAt: new Date() };
      const fixture = await scenario({ schedule: { bachelorProject } });
      const elective = await offeredCourse(fixture.student, 2, { courseType: "ELECTIVE" });
      await record(fixture.student, elective.course, { status: "FAILED", grade: "F" });
      const view = await eligible(fixture);
      const byId = new Map(view.data.mandatoryCourses.map((item) => [item.courseId, item]));
      assert.equal(byId.get(String(fixture.mandatory.course._id)).selectable, true);
      assert.equal(byId.get(String(elective.course._id)).selectable, false);
      assert.match(byId.get(String(elective.course._id)).unavailableReason, /core and humanities/);
      assert.equal((await addMandatory(fixture, coordinator, bodyFor(elective.offering))).status, 409);
      // The project uses the whole standard allowance, so even a core course
      // needs an approved bachelor-project extra-hours request.
      assert.equal((await addMandatory(fixture)).status, 409);
      assert.equal((await read(fixture)).entries.length, 0);
    });

    await check("invalid stored draft entries and write failures leave the draft unchanged", async () => {
      const orphan = await scenario({ hours: 4 });
      await Schedule.updateOne({ _id: orphan.schedule._id }, { $set: { "entries.0.courseOffering": id() } });
      const orphanBefore = snapshot(await read(orphan));
      assert.equal((await addMandatory(orphan)).status, 409);
      assert.deepEqual(snapshot(await read(orphan)), orphanBefore);

      const fixture = await scenario();
      const before = snapshot(await read(fixture));
      const originalUpdate = Schedule.findOneAndUpdate;
      const originalError = console.error;
      try {
        Schedule.findOneAndUpdate = async () => { throw new Error("Simulated private update failure"); };
        console.error = () => {};
        const response = await addMandatory(fixture);
        assert.equal(response.status, 500);
        assert.equal(response.data.message, "Unable to add the mandatory course to the draft schedule.");
        assert.deepEqual(snapshot(await read(fixture)), before);
      } finally { Schedule.findOneAndUpdate = originalUpdate; console.error = originalError; }
      assert.equal((await addMandatory(fixture)).status, 201);
    });

    console.log(`${passed} requirement-63 checks passed (isolated MongoDB).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName &&
          /^devs1_r63_test_[a-f0-9]{20}$/.test(databaseName)) {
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
