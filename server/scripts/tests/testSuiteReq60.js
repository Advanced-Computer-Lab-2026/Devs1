#!/usr/bin/env node
// Requirement 60: node scripts/tests/testSuiteReq60.js
// Runs against a unique, temporary MongoDB database (TEST_MONGODB_URI or the
// configured cluster) through the real routes, Joi validators, services and
// models. The application database is never read, seeded or cleared; the
// temporary database is dropped when the suite ends.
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
const BachelorProject = require("../../src/models/BachelorProject");
const BachelorOffering = require("../../src/models/BachelorOffering");
const {
  bachelorCompanionCategory,
  evaluateBachelorEligibility,
} = require("../../src/services/bachelorProjectService");

let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};
const snapshot = (value) => JSON.parse(JSON.stringify(value));

async function run() {
  const databaseName = `devs1_r60_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI.");
  const originalSecret = process.env.JWT_SECRET;
  let server;
  try {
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
      return save(User, { username: `bachelor-${nextUser}`, fullName: `Bachelor User ${nextUser}`,
        email: `bachelor.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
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
    const termFixture = (academicYear, season, offset = 0) => {
      const now = Date.now() + offset * day;
      return save(AcademicTerm, { academicYear, season,
        termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 150 * day),
        teachingStartDate: new Date(now), teachingEndDate: new Date(now + 100 * day),
        registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
        advisingStartDate: new Date(now - day), advisingDeadline: new Date(now + 20 * day),
        wholeScheduleSwapDeadline: new Date(now + 20 * day) });
    };
    const term = await termFixture("2026/2027", "WINTER");
    const summerTerm = await termFixture("2026/2027", "SUMMER");
    const previousTerm = await termFixture("2025/2026", "WINTER", -370);
    const laterTerm = await termFixture("2025/2026", "SPRING", -200);

    // One MET catalogue shared by every student, as in the real curriculum.
    const course = (code, name, hours, semester, courseType = "CORE") => save(Course, {
      code, name, creditHours: hours, lectureHours: hours, courseType, faculty: "MET", majors: ["CS", "DMET"],
      recommendedSemester: semester, offeringSeasons: [semester % 2 ? "WINTER" : "SPRING"],
    });
    const english = {
      as: await course("AS 102", "English for Academic Purposes", 2, 1, "HUMA"),
      sm: await course("SM 101", "Scientific Methods", 2, 2, "HUMA"),
      cps: await course("CPS 402", "Communication and Presentation Skills", 2, 4, "HUMA"),
      rpw: await course("RPW 401", "Research Paper Writing", 2, 4, "HUMA"),
    };
    const curriculum = {
      ...english,
      de1: await course("DE 101", "German 1", 4, 1, "HUMA"),
      c1: await course("TEST 101", "Core One", 4, 1),
      c3: await course("TEST 301", "Core Three", 4, 3),
      c6: await course("TEST 601", "Core Six", 4, 6),
      mngt: await course("MNGT 601", "Introduction to Management", 2, 6),
    };
    await course("ELEC 901", "Elective", 4, 9, "ELECTIVE");

    const offered = async (code, name, hours, courseType = "CORE") => {
      const saved = await course(code, name, hours, 7, courseType);
      const groups = Array.from({ length: Math.ceil(hours / 2) }, (_, index) => ({
        type: "LECTURE", major: "CS", groupNumber: 1, day: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY"][index],
        frequency: "WEEKLY", startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, assignedStudentCount: 0,
      }));
      const offering = await save(CourseOffering, { course: saved._id, academicTerm: term._id, publicationStatus: "PUBLISHED",
        instructors: [{ fullName: "Dr. Sample Instructor", email: "sample.instructor@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }], groups });
      return { course: saved, offering };
    };
    const core1 = await offered("TEST 701", "Core Seven A", 4);
    const core2 = await offered("TEST 703", "Core Seven B", 4);
    const core3 = await offered("TEST 705", "Core Seven C", 2);
    const huma1 = await offered("TEST 707", "Seminar", 2);
    const huma2 = await offered("TEST 709", "Advanced Seminar", 2);
    const huma3 = await offered("TEST 711", "Seminar in Ethics", 2);
    const elective = await offered("ELEC 903", "Elective Seven", 4, "ELECTIVE");

    let nextStudent = 60000;
    // overrides: { courseKey: [records...] } replaces the default passing record.
    const scenario = async ({ overrides = {}, grade = "B", student: studentInput = {}, draft = true,
      draftTerm = term, entries = [], status = "DRAFT" } = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT");
      const student = await save(Student, { user: user._id, studentId: `90-${nextStudent}`, faculty: "MET",
        studentType: "ADVISING", major: "CS", currentSemester: 8, gpa: 2,
        academicStanding: "GOOD_ACADEMIC_STANDING", ...studentInput });
      for (const [key, catalogueCourse] of Object.entries(curriculum)) {
        const attempts = overrides[key] ?? [{ status: "COMPLETED", grade }];
        for (const attempt of attempts) {
          await save(AcademicRecord, { student: student._id, course: catalogueCourse._id,
            academicTerm: attempt.academicTerm || previousTerm._id, creditHours: catalogueCourse.creditHours, ...attempt });
        }
      }
      const schedule = draft ? await save(Schedule, { student: student._id, academicTerm: draftTerm._id,
        scheduleType: "ADVISING", status, version: 2, entries,
        registeredCreditHours: entries.reduce((total, entry) => total + entry.creditHours, 0) }) : null;
      return { user, student, schedule };
    };
    const failed = (input = {}) => [{ status: "FAILED", grade: "F", ...input }];
    const entryFor = ({ course: entryCourse, offering }, input = {}) => ({ course: entryCourse._id,
      courseOffering: offering._id, creditHours: entryCourse.creditHours, isMandatory: false, ...input });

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
    const projectUrl = (fixture) => `/api/advising-students/${fixture.student.studentId}/draft-schedule/bachelor-project`;
    const addBody = (fixture, input = {}) => ({ academicTerm: String(fixture.schedule?.academicTerm || term._id),
      season: "WINTER", version: fixture.schedule?.version ?? 2, ...input });
    const addProject = (fixture, actor = coordinator, body = addBody(fixture)) => request(projectUrl(fixture), actor, body);
    const removeProject = (fixture, version, actor = coordinator) =>
      request(projectUrl(fixture), actor, { academicTerm: String(term._id), version }, "DELETE");
    const eligibleCourses = (fixture, actor = coordinator) =>
      request(`/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${term._id}`, actor);
    const addCourse = (fixture, target, version, actor = coordinator) =>
      request(`/api/advising-students/${fixture.student.studentId}/draft-schedule/courses`, actor,
        { academicTerm: String(term._id), courseOffering: String(target.offering._id), version });
    const requestExtraHours = (fixture, targets, version, actor = advisorUser) =>
      request(`/api/advising-students/${fixture.student.studentId}/extra-hours-requests`, actor, {
        academicTerm: String(term._id), version,
        items: targets.map((target) => ({ course: String(target.course._id), requestedHours: target.course.creditHours })),
      });
    const read = (fixture) => Schedule.findById(fixture.schedule._id).lean();

    await check("eligibility requires semester 1-6 and English completion with at most two failed courses", async () => {
      const cases = [
        [{}, true],
        [{ overrides: { c3: failed(), c6: failed() } }, true],
        [{ overrides: { c6: [{ status: "UNATTENDED", grade: "FA" }] } }, true],
        [{ overrides: { c3: [...failed(), { status: "COMPLETED", grade: "B", academicTerm: laterTerm._id }] } }, true],
        [{ overrides: { c1: failed(), c3: failed(), c6: failed() } }, false],
        [{ overrides: { rpw: failed() } }, false],
        [{ overrides: { as: [] } }, false],
        [{ overrides: { c6: [] } }, false],
        [{ overrides: { c6: [{ status: "CURRENT" }] } }, false],
        [{ overrides: { mngt: [] } }, false],
        // The bachelor project starts from semester 7, even with a complete transcript.
        [{ student: { currentSemester: 6 } }, false],
        [{ student: { currentSemester: 7 } }, true],
      ];
      for (const [input, expected] of cases) {
        const fixture = await scenario(input);
        const response = await eligibleCourses(fixture);
        assert.equal(response.status, 200);
        assert.equal(response.data.bachelorProject.eligible, expected, JSON.stringify(input));
        assert.equal(response.data.bachelorProject.canAdd, expected);
        if (!expected) assert.ok(response.data.bachelorProject.reasons.length > 0);
      }
      const twoFailed = await scenario({ overrides: { c3: failed(), de1: failed() } });
      const summary = (await eligibleCourses(twoFailed)).data.bachelorProject;
      assert.deepEqual(summary.failedCourses.map((item) => item.code), ["DE 101", "TEST 301"]);
      const missingRpw = await scenario({ overrides: { rpw: failed() } });
      assert.match((await eligibleCourses(missingRpw)).data.bachelorProject.reasons.join(" "), /RPW 401/);
      // Electives and later-semester courses are not part of the semester 1-6 requirement.
      const pure = evaluateBachelorEligibility({ student: { faculty: "MET", major: "CS" }, records: [],
        catalogue: [{ _id: "e", code: "ELEC 901", courseType: "ELECTIVE", faculty: "MET", recommendedSemester: 1 },
          { _id: "x", code: "TEST 801", courseType: "CORE", faculty: "MET", recommendedSemester: 8 }] });
      assert.deepEqual(pure.incompleteCourses, []);
    });

    await check("companion classification follows the requirement's humanities list", async () => {
      assert.equal(bachelorCompanionCategory({ code: "DE 404", courseType: "HUMA" }), "HUMANITIES");
      assert.equal(bachelorCompanionCategory({ code: "MNGT 601", courseType: "CORE" }), "HUMANITIES");
      assert.equal(bachelorCompanionCategory({ code: "HUMA 1001", courseType: "HUMA" }), "HUMANITIES");
      assert.equal(bachelorCompanionCategory({ code: "CSEN 999", name: "Seminar", courseType: "CORE" }), "HUMANITIES");
      assert.equal(bachelorCompanionCategory({ code: "CSEN 701", courseType: "CORE" }), "CORE");
      assert.equal(bachelorCompanionCategory({ code: "RPW 401", courseType: "HUMA" }), null);
      assert.equal(bachelorCompanionCategory({ code: "ELEC 901", courseType: "ELECTIVE" }), null);
    });

    await check("only active advising staff can add the project", async () => {
      const fixture = await scenario();
      for (const [actor, status] of [[null, 401], [fixture.user, 403], [administrator, 403], [inactive, 403],
        [removedUser, 403], [{ _id: administrator._id, role: "COORDINATOR" }, 401]]) {
        assert.equal((await addProject(fixture, actor)).status, status);
      }
      assert.equal((await read(fixture)).bachelorProject, undefined);
    });

    await check("Joi rejects missing or invalid season, version, identifiers and server-owned fields", async () => {
      const fixture = await scenario();
      for (const body of [{}, addBody(fixture, { season: undefined }), addBody(fixture, { season: "SUMMER" }),
        addBody(fixture, { season: "winter" }), addBody(fixture, { season: null }), addBody(fixture, { version: "2" }),
        addBody(fixture, { version: 0 }), addBody(fixture, { version: 2.5 }), addBody(fixture, { academicTerm: "bad" }),
        addBody(fixture, { addedBy: String(coordinator._id) }), addBody(fixture, { addedAt: new Date() }),
        addBody(fixture, { entries: [] })]) {
        const response = await addProject(fixture, coordinator, body);
        assert.equal(response.status, 400, JSON.stringify(body));
      }
      assert.equal((await request("/api/advising-students/bad/draft-schedule/bachelor-project", coordinator,
        addBody(fixture))).status, 400);
      assert.equal((await request(projectUrl(fixture), coordinator, { academicTerm: String(term._id) }, "DELETE")).status, 400);
      assert.equal((await read(fixture)).version, 2);
    });

    await check("Advisors and Coordinators add the project for the draft term's season", async () => {
      for (const actor of [advisorUser, coordinator]) {
        const fixture = await scenario();
        const offeringsBefore = snapshot(await CourseOffering.find({ academicTerm: term._id }).lean());
        const response = await addProject(fixture, actor);
        assert.equal(response.status, 201, JSON.stringify(response.data));
        assert.equal(response.data.bachelorProject.season, "WINTER");
        assert.equal(response.data.draft.version, 3);
        const saved = await read(fixture);
        assert.equal(saved.bachelorProject.season, "WINTER");
        assert.equal(String(saved.bachelorProject.addedBy), String(actor._id));
        assert.ok(saved.bachelorProject.addedAt instanceof Date);
        assert.equal(saved.version, 3);
        assert.equal(saved.status, "DRAFT");
        assert.equal(saved.entries.length, 0);
        assert.equal(saved.registeredCreditHours, 0);
        assert.equal(String(saved.lastUpdatedBy), String(actor._id));
        assert.deepEqual(snapshot(await CourseOffering.find({ academicTerm: term._id }).lean()), offeringsBefore);
        const summary = (await eligibleCourses(fixture)).data.bachelorProject;
        assert.equal(summary.selected.season, "WINTER");
        assert.equal(summary.canAdd, false);
        assert.equal(summary.canRemove, true);
      }
    });

    await check("ineligible students are rejected; the other season or a Summer draft plans the project", async () => {
      for (const input of [{ overrides: { c1: failed(), c3: failed(), c6: failed() } }, { student: { currentSemester: 6 } }]) {
        const ineligible = await scenario(input);
        const response = await addProject(ineligible);
        assert.equal(response.status, 409);
        assert.match(response.data.message, /not eligible/);
        assert.equal((await read(ineligible)).version, 2);
      }

      // Spring on a Winter draft is planned for the next Spring term, even with courses selected.
      const planned = await scenario({ entries: [entryFor(core3)] });
      const options = (await eligibleCourses(planned)).data.bachelorProject.seasonOptions;
      assert.deepEqual(options.map(({ season, takenThisTerm, available }) => ({ season, takenThisTerm, available })), [
        { season: "WINTER", takenThisTerm: true, available: false },
        { season: "SPRING", takenThisTerm: false, available: true },
      ]);
      const response = await addProject(planned, coordinator, addBody(planned, { season: "SPRING" }));
      assert.equal(response.status, 201, JSON.stringify(response.data));
      assert.deepEqual({ season: response.data.bachelorProject.season, takenThisTerm: response.data.bachelorProject.takenThisTerm },
        { season: "SPRING", takenThisTerm: false });
      const saved = await read(planned);
      assert.equal(saved.bachelorProject.season, "SPRING");
      assert.equal(saved.entries.length, 1);
      // The Winter draft keeps its normal allowance, course list and limits.
      const view = (await eligibleCourses(planned, advisorUser)).data;
      assert.equal(view.extraHours.bachelorProject, false);
      assert.equal(view.extraHours.standardCreditHourAllowance, 24);
      assert.ok(view.courses.some((item) => item.code === "ELEC 903"));
      assert.equal(view.bachelorProject.selected.takenThisTerm, false);
      // Planning does not change the draft version, so course selection continues from version 2.
      assert.equal(saved.version, 2);
      assert.equal((await addCourse(planned, elective, 2)).status, 201);
      // A planned project has no dependent courses, so it can be removed with courses in the draft.
      assert.equal((await removeProject(planned, 3)).status, 200);
      assert.equal((await read(planned)).entries.length, 2);

      const summer = await scenario({ draftTerm: summerTerm });
      const summerResponse = await addProject(summer, coordinator, addBody(summer, { season: "WINTER" }));
      assert.equal(summerResponse.status, 201, JSON.stringify(summerResponse.data));
      assert.equal(summerResponse.data.bachelorProject.takenThisTerm, false);
    });

    await check("duplicate, stale, concurrent and non-draft additions cannot change the draft twice", async () => {
      const fixture = await scenario();
      assert.equal((await addProject(fixture)).status, 201);
      const before = snapshot(await read(fixture));
      assert.equal((await addProject(fixture, coordinator, addBody(fixture, { version: 3 }))).status, 409);
      assert.equal((await addProject(fixture, coordinator, addBody(fixture, { version: 2 }))).status, 409);
      assert.deepEqual(snapshot(await read(fixture)), before);

      const concurrent = await scenario();
      const results = await Promise.all([addProject(concurrent, advisorUser), addProject(concurrent, coordinator)]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      assert.equal((await read(concurrent)).version, 3);

      const missing = await scenario({ draft: false });
      assert.equal((await addProject(missing)).status, 409);
      for (const status of ["READY_FOR_STUDENT_REVIEW", "PROCESSED", "REOPENED"]) {
        const locked = await scenario({ status });
        assert.equal((await addProject(locked)).status, 409);
        assert.equal((await read(locked)).bachelorProject, undefined);
      }
      const inactiveStudent = await scenario({ student: { enrollmentStatus: "INACTIVE" } });
      assert.equal((await addProject(inactiveStudent)).status, 409);
    });

    await check("drafts with courses or open extra-hours requests cannot take the project this term", async () => {
      const withCourse = await scenario({ entries: [entryFor(core3)] });
      const response = await addProject(withCourse);
      assert.equal(response.status, 409);
      assert.match(response.data.message, /before selecting courses/);
      assert.equal((await read(withCourse)).bachelorProject, undefined);

      const withRequest = await scenario();
      await save(ExtraHoursRequest, { student: withRequest.student._id, requestingAdvisor: advisor._id,
        academicTerm: term._id, requestedItems: [{ course: core1.course._id, requestedHours: 2,
          pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }], totalRequestedHours: 2,
        standardCreditHourAllowance: 24, totalAllowedCreditHours: 26, totalCost: 1600,
        eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 24,
          resultingCreditHours: 26, maximumCreditHours: 27, eligible: true } });
      assert.equal((await addProject(withRequest)).status, 409);
      assert.equal((await read(withRequest)).bachelorProject, undefined);
      // Planning it for Spring does not depend on this term's request.
      assert.equal((await addProject(withRequest, coordinator, addBody(withRequest, { season: "SPRING" }))).status, 201);
    });

    await check("with the project, only core and humanities courses are offered and all of them are extra hours", async () => {
      const fixture = await scenario();
      assert.equal((await addProject(fixture)).status, 201);
      const response = await eligibleCourses(fixture, advisorUser);
      const codes = response.data.courses.map((item) => item.code);
      assert.ok(!codes.includes("ELEC 903"));
      for (const code of ["TEST 701", "TEST 703", "TEST 705", "TEST 707", "TEST 709", "TEST 711"]) assert.ok(codes.includes(code));
      assert.equal(response.data.courses.find((item) => item.code === "TEST 707").bachelorCategory, "HUMANITIES");
      assert.equal(response.data.courses.find((item) => item.code === "TEST 701").bachelorCategory, "CORE");
      const { extraHours } = response.data;
      assert.equal(extraHours.canRequest, true);
      assert.equal(extraHours.bachelorProject, true);
      assert.equal(extraHours.standardCreditHourAllowance, 0);
      assert.deepEqual(extraHours.companionLimits, { maxCourses: 4, maxCore: 2, maxHumanities: 2 });
      assert.ok(!extraHours.options.some((option) => option.code === "ELEC 903"));
      // Without an activated approval even a 2-hour course exceeds the 0-hour allowance.
      const blocked = await addCourse(fixture, core3, 3);
      assert.equal(blocked.status, 409);
      assert.equal((await read(fixture)).entries.length, 0);
      // Without the project the same student's courses fit the 24-hour allowance.
      const plain = await scenario();
      const plainCourses = await eligibleCourses(plain, advisorUser);
      assert.ok(plainCourses.data.courses.some((item) => item.code === "ELEC 903"));
      assert.equal(plainCourses.data.extraHours.standardCreditHourAllowance, 24);
      assert.equal((await addCourse(plain, core3, 2)).status, 201);
    });

    await check("companion extra-hours requests enforce two core and two humanities courses", async () => {
      const fixture = await scenario();
      assert.equal((await addProject(fixture)).status, 201);
      for (const targets of [[core1, core2, core3], [huma1, huma2, huma3], [core1, core2, huma1, huma2, huma3]]) {
        const response = await requestExtraHours(fixture, targets, 3);
        assert.equal(response.status, 409, targets.map((target) => target.course.code).join());
        assert.match(response.data.message, /At most/);
      }
      assert.equal((await requestExtraHours(fixture, [elective], 3)).status, 409);
      assert.equal((await requestExtraHours(fixture, [core1], 3, coordinator)).status, 403);
      assert.equal(await ExtraHoursRequest.countDocuments({ student: fixture.student._id }), 0);

      // Twelve extra hours exceed requirement 83's +3 limit but satisfy requirement 60.
      const response = await requestExtraHours(fixture, [core1, core2, huma1, huma2], 3);
      assert.equal(response.status, 201, JSON.stringify(response.data));
      assert.equal(response.data.request.bachelorProjectCompanion, true);
      assert.equal(response.data.request.totalRequestedHours, 12);
      assert.equal(response.data.request.totalCost, 12 * 800);
      const saved = await ExtraHoursRequest.findById(response.data.request.requestId).lean();
      assert.equal(saved.standardCreditHourAllowance, 0);
      assert.equal(saved.bachelorProjectCompanion, true);
      assert.equal(saved.totalAllowedCreditHours, 12);
      assert.equal(saved.eligibilitySnapshot.maximumCreditHours, 34);
      assert.deepEqual(saved.requestedItems.map((item) => item.requestedHours), [4, 4, 2, 2]);

      // The pending request keeps the project in place and blocks a second request.
      assert.equal((await removeProject(fixture, 3)).status, 409);
      assert.equal((await requestExtraHours(fixture, [core3], 3)).status, 409);

      // Requirement 87: the Coordinator approves using the bachelor-project limits.
      const decision = await request(`/api/coordinator/extra-hours-requests/${saved._id}/decision`, coordinator,
        { status: "APPROVED", responseNote: "Bachelor-project courses approved." }, "PATCH");
      assert.equal(decision.status, 200, JSON.stringify(decision.data));
      const list = await request("/api/coordinator/extra-hours-requests", coordinator);
      assert.equal(list.data.requests.find((item) => item.id === String(saved._id)).bachelorProjectCompanion, true);

      // Approved courses not yet in the draft still count toward the four-course limit.
      assert.equal((await requestExtraHours(fixture, [core3], 3)).status, 409);

      // Settlement (requirements 91-92) is simulated here; then the courses are added in request order.
      await ExtraHoursRequest.updateOne({ _id: saved._id }, { $set: { settlementStatus: "PAID", settlementOption: "WALLET" } });
      let version = 3;
      for (const target of [core1, core2, huma1, huma2]) {
        const added = await addCourse(fixture, target, version);
        assert.equal(added.status, 201, `${target.course.code}: ${JSON.stringify(added.data)}`);
        version += 1;
      }
      const draft = await read(fixture);
      assert.equal(draft.entries.length, 4);
      assert.ok(draft.entries.every((entry) => entry.addedThroughExtraHours));
      assert.equal(draft.registeredCreditHours, 12);
      assert.equal(draft.bachelorProject.season, "WINTER");
      assert.equal((await addCourse(fixture, huma3, version)).status, 409);
      const summary = (await eligibleCourses(fixture)).data.bachelorProject;
      assert.deepEqual(summary.companions, { total: 4, core: 2, humanities: 2 });
      // Courses depend on the project, so it cannot be removed while they are in the draft.
      const removal = await removeProject(fixture, version);
      assert.equal(removal.status, 409);
      assert.match(removal.data.message, /Remove the courses/);
    });

    await check("ordinary approvals cannot be used for bachelor drafts and normal limits still apply without the project", async () => {
      const fixture = await scenario();
      assert.equal((await addProject(fixture)).status, 201);
      await save(ExtraHoursRequest, { student: fixture.student._id, requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems: [{ course: core3.course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
        totalRequestedHours: 2, standardCreditHourAllowance: 24, totalAllowedCreditHours: 26, totalCost: 1600,
        eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 24,
          resultingCreditHours: 26, maximumCreditHours: 27, eligible: true },
        decisionStatus: "APPROVED", decidedBy: coordinator._id, decidedAt: new Date(), settlementStatus: "PAID" });
      assert.equal((await addCourse(fixture, core3, 3)).status, 409);

      // Requirement 83 regression: without the project the +3-hour limit is unchanged.
      const plain = await scenario({ entries: [entryFor(core1), entryFor(core2)] });
      const normal = await eligibleCourses(plain, advisorUser);
      assert.equal(normal.data.extraHours.bachelorProject, false);
      assert.equal(normal.data.extraHours.maximumCreditHours, 27);
      // With courses selected it can only be planned for Spring, not taken this Winter.
      assert.deepEqual(normal.data.bachelorProject.seasonOptions.map((option) => option.available), [false, true]);
    });

    await check("probation students may take the project but receive no extra hours", async () => {
      const fixture = await scenario({ grade: "D+" });
      assert.equal((await addProject(fixture)).status, 201);
      const response = await eligibleCourses(fixture, advisorUser);
      assert.equal(response.data.extraHours.canRequest, false);
      assert.match(response.data.extraHours.message, /Probation/);
      assert.equal((await requestExtraHours(fixture, [core1], 3)).status, 409);
      assert.equal((await addCourse(fixture, core3, 3)).status, 409);
    });

    await check("the project can be removed from a draft with no dependent courses or requests", async () => {
      const fixture = await scenario();
      assert.equal((await addProject(fixture)).status, 201);
      assert.equal((await removeProject(fixture, 2)).status, 409);
      const response = await removeProject(fixture, 3, advisorUser);
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.bachelorProject, null);
      const saved = await read(fixture);
      assert.equal(saved.bachelorProject, undefined);
      assert.equal(saved.version, 4);
      assert.equal((await removeProject(fixture, 4)).status, 409);
      assert.equal((await addProject(fixture, coordinator, addBody(fixture, { version: 4 }))).status, 201);
    });

    await check("Advisors plan and unplan the project on any advising schedule, even outside advising", async () => {
      const spring = (fixture, input = {}) => addBody(fixture, { season: "SPRING", ...input });
      for (const status of ["PROCESSED", "READY_FOR_STUDENT_REVIEW", "REOPENED", "DRAFT"]) {
        const fixture = await scenario({ status, entries: [entryFor(core3)] });
        // Taking it this term still needs an open, empty draft.
        assert.equal((await addProject(fixture)).status, 409, status);
        const planned = await addProject(fixture, advisorUser, spring(fixture));
        assert.equal(planned.status, 201, `${status}: ${JSON.stringify(planned.data)}`);
        let saved = await read(fixture);
        assert.equal(saved.bachelorProject.season, "SPRING");
        assert.equal(saved.status, status);
        assert.equal(saved.version, 2, "planning does not change the schedule version");
        assert.equal(saved.entries.length, 1);
        assert.equal((await addProject(fixture, advisorUser, spring(fixture))).status, 409, "already planned");
        const unplanned = await removeProject(fixture, 2, advisorUser);
        assert.equal(unplanned.status, 200, `${status}: ${JSON.stringify(unplanned.data)}`);
        saved = await read(fixture);
        assert.equal(saved.bachelorProject, undefined);
        assert.equal(saved.version, 2);
        assert.equal((await removeProject(fixture, 2)).status, 409, "nothing left to unplan");
      }

      // Outside the advising period only planning stays available.
      const start = term.advisingStartDate;
      try {
        term.advisingStartDate = new Date(Date.now() + 5 * day);
        await term.save();
        const closed = await scenario();
        const options = (await request(`/api/advising-students/${closed.student.studentId}`, advisorUser)).data.bachelorProject.seasonOptions;
        assert.deepEqual(options.map((option) => [option.season, option.available]), [["WINTER", false], ["SPRING", true]]);
        assert.match(options[0].message, /advising period/);
        assert.equal((await addProject(closed)).status, 409);
        assert.equal((await addProject(closed, advisorUser, spring(closed))).status, 201);
        const summary = (await request(`/api/advising-students/${closed.student.studentId}`, advisorUser)).data.bachelorProject;
        assert.equal(summary.canRemove, true);
        assert.equal((await removeProject(closed, 2)).status, 200);
      } finally {
        term.advisingStartDate = start;
        await term.save();
      }

      // Planning still needs an eligible, active student with a schedule; staff rules are unchanged.
      assert.equal((await addProject(await scenario({ overrides: { rpw: failed() } }), coordinator,
        { academicTerm: String(term._id), season: "SPRING", version: 2 })).status, 409);
      const noSchedule = await scenario({ draft: false });
      assert.equal((await addProject(noSchedule, coordinator, { academicTerm: String(term._id), season: "SPRING", version: 1 })).status, 409);
      const inactiveStudent = await scenario({ student: { enrollmentStatus: "INACTIVE" } });
      assert.equal((await addProject(inactiveStudent, coordinator, spring(inactiveStudent))).status, 409);
      const guarded = await scenario({ status: "PROCESSED" });
      for (const [actor, status] of [[guarded.user, 403], [administrator, 403], [removedUser, 403]]) {
        assert.equal((await addProject(guarded, actor, spring(guarded))).status, status);
      }
      const results = await Promise.all([addProject(guarded, advisorUser, spring(guarded)), addProject(guarded, coordinator, spring(guarded))]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
    });

    await check("advising details carry the project state for the current term's draft", async () => {
      const details = async (fixture) => (await request(`/api/advising-students/${fixture.student.studentId}`, advisorUser)).data;
      const fixture = await scenario();
      let project = (await details(fixture)).bachelorProject;
      assert.equal(project.academicTerm.id, String(term._id));
      assert.equal(project.eligible, true);
      assert.equal(project.canAdd, true);
      assert.deepEqual(project.draft, { version: 2, status: "DRAFT" });
      assert.equal((await addProject(fixture, advisorUser, addBody(fixture, { version: project.draft.version }))).status, 201);
      project = (await details(fixture)).bachelorProject;
      assert.equal(project.selected.season, "WINTER");
      assert.equal(project.canRemove, true);
      assert.equal(project.draft.version, 3);

      const noDraft = (await details(await scenario({ draft: false }))).bachelorProject;
      assert.equal(noDraft.draft, null);
      assert.equal(noDraft.canAdd, false);
      assert.match(noDraft.message, /Create a draft schedule/);
      const ineligible = (await details(await scenario({ overrides: { rpw: failed() } }))).bachelorProject;
      assert.equal(ineligible.eligible, false);
      assert.equal(ineligible.canAdd, false);
    });

    // Requirement 60: bachelor catalogue (Administrators), offerings with weekly
    // supervisor meetings, and adding an offering to a draft like a course.
    const projectBody = (input = {}) => ({ code: "BP-001", title: "Adaptive timetabling",
      description: "Scheduling with constraint solvers.", supervisor: { fullName: "Dr. Mona Salem", email: "mona.salem@guc.edu.eg" },
      majors: ["CS"], ...input });
    const meetingsBody = [{ day: "SUNDAY", startTime: "10:00", endTime: "11:30", location: "C7.201" },
      { day: "WEDNESDAY", startTime: "13:45", endTime: "15:15", location: "" }];
    const createProject = async (input) => (await request("/api/bachelor-projects", administrator, projectBody(input))).data.project;
    const createOffering = async (project, input = {}, publish = true) => {
      const created = await request("/api/bachelor-offerings", administrator,
        { bachelorProject: project.id, academicTerm: String(term._id), meetings: meetingsBody, ...input });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      if (publish) {
        const published = await request(`/api/bachelor-offerings/${created.data.offering.id}/publication`, administrator,
          { publicationStatus: "PUBLISHED" }, "PATCH");
        assert.equal(published.status, 200, JSON.stringify(published.data));
      }
      return created.data.offering;
    };
    const offeringUrl = (fixture) => `/api/advising-students/${fixture.student.studentId}/draft-schedule/bachelor-offering`;
    const addOffering = (fixture, offering, version, actor = advisorUser) =>
      request(offeringUrl(fixture), actor, { academicTerm: String(term._id), bachelorOffering: offering.id, version });
    const removeOffering = (fixture, version, actor = advisorUser) =>
      request(offeringUrl(fixture), actor, { academicTerm: String(term._id), version }, "DELETE");

    await check("Administrators manage the bachelor catalogue; staff browse it", async () => {
      for (const invalid of [projectBody({ code: "PROJECT-1" }), projectBody({ title: "" }), projectBody({ description: "short" }),
        projectBody({ majors: [] }), projectBody({ majors: ["CS", "CS"] }), projectBody({ majors: ["MECH"] }),
        projectBody({ supervisor: undefined }), projectBody({ supervisor: { fullName: "" } }),
        projectBody({ supervisor: { fullName: "Dr. X Y", email: "x@gmail.com" } }), projectBody({ id: "x" })]) {
        assert.equal((await request("/api/bachelor-projects", administrator, invalid)).status, 400, JSON.stringify(invalid));
      }
      for (const actor of [coordinator, advisorUser]) {
        assert.equal((await request("/api/bachelor-projects", actor, projectBody())).status, 403);
      }
      const created = await request("/api/bachelor-projects", administrator, projectBody({ code: "bp-001" }));
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.deepEqual(created.data.project.supervisor, { fullName: "Dr. Mona Salem", email: "mona.salem@guc.edu.eg" });
      assert.equal(created.data.project.code, "BP-001");
      assert.equal((await request("/api/bachelor-projects", administrator, projectBody())).status, 409);
      const noEmail = await createProject({ code: "BP-002", title: "Video annotation tool", majors: ["DMET", "CS"],
        supervisor: { fullName: "Dr. Omar Nabil", email: "" } });
      assert.equal(noEmail.supervisor.email, "");
      await createProject({ code: "BP-003", title: "Image restoration", majors: ["DMET"], supervisor: { fullName: "Dr. Sara Adel" } });

      const list = await request("/api/bachelor-projects", coordinator);
      assert.deepEqual(list.data.projects.map((project) => project.code), ["BP-001", "BP-002", "BP-003"]);
      assert.deepEqual((await request("/api/bachelor-projects?major=cs", advisorUser)).data.projects.map((p) => p.code), ["BP-001", "BP-002"]);
      assert.deepEqual((await request("/api/bachelor-projects?search=omar", advisorUser)).data.projects.map((p) => p.code), ["BP-002"]);
      for (const [actor, status] of [[null, 401], [removedUser, 403], [(await scenario({ draft: false })).user, 403]]) {
        assert.equal((await request("/api/bachelor-projects", actor)).status, status);
      }
      assert.equal((await request("/api/bachelor-projects?major=MECH", coordinator)).status, 400);

      const updated = await request(`/api/bachelor-projects/${noEmail.id}`, administrator,
        projectBody({ code: "BP-002", title: "Lecture video annotation", majors: ["DMET"] }), "PUT");
      assert.equal(updated.status, 200, JSON.stringify(updated.data));
      assert.equal(updated.data.project.title, "Lecture video annotation");
      assert.equal((await request(`/api/bachelor-projects/${noEmail.id}`, administrator, projectBody({ code: "BP-001" }), "PUT")).status, 409);
      assert.equal((await request(`/api/bachelor-projects/${String(new mongoose.Types.ObjectId())}`, administrator, projectBody({ code: "BP-009" }), "PUT")).status, 404);
      assert.equal((await request(`/api/bachelor-projects/${noEmail.id}`, administrator, undefined, "DELETE")).status, 200);
      assert.equal((await request("/api/bachelor-projects", coordinator)).data.count, 2);
    });

    await check("Administrators offer projects per Winter or Spring term with 1-5 weekly meetings", async () => {
      const project = (await request("/api/bachelor-projects?search=BP-001", administrator)).data.projects[0];
      const body = (input = {}) => ({ bachelorProject: project.id, academicTerm: String(term._id), meetings: meetingsBody, ...input });
      for (const invalid of [body({ meetings: [] }), body({ meetings: Array(6).fill(meetingsBody[0]) }),
        body({ meetings: [{ ...meetingsBody[0], day: "FUNDAY" }] }), body({ meetings: [{ ...meetingsBody[0], startTime: "09:00" }] }),
        body({ bachelorProject: "bad" }), body({ assignedStudent: String(new mongoose.Types.ObjectId()) })]) {
        assert.equal((await request("/api/bachelor-offerings", administrator, invalid)).status, 400, JSON.stringify(invalid));
      }
      // Approved pair and distinct slots are enforced by the model.
      assert.equal((await request("/api/bachelor-offerings", administrator,
        body({ meetings: [{ day: "SUNDAY", startTime: "08:15", endTime: "11:30" }] }))).status, 400);
      assert.equal((await request("/api/bachelor-offerings", administrator,
        body({ meetings: [meetingsBody[0], meetingsBody[0]] }))).status, 400);
      assert.equal((await request("/api/bachelor-offerings", administrator, body({ academicTerm: String(summerTerm._id) }))).status, 409);
      assert.equal((await request("/api/bachelor-offerings", coordinator, body())).status, 403);

      const created = await request("/api/bachelor-offerings", administrator, body());
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.equal(created.data.offering.meetingsPerWeek, 2);
      assert.equal(created.data.offering.publicationStatus, "DRAFT");
      assert.equal((await request("/api/bachelor-offerings", administrator, body())).status, 409, "one offering per project and term");
      const id = created.data.offering.id;
      const edited = await request(`/api/bachelor-offerings/${id}`, administrator, { meetings: [meetingsBody[1]] }, "PUT");
      assert.equal(edited.data.offering.meetingsPerWeek, 1);
      assert.equal((await request(`/api/bachelor-offerings/${id}`, administrator, { meetings: meetingsBody, bachelorProject: project.id }, "PUT")).status, 400);
      assert.equal((await request(`/api/bachelor-offerings/${id}/publication`, administrator, { publicationStatus: "PUBLISHED" }, "PATCH")).data.offering.publicationStatus, "PUBLISHED");
      const list = await request(`/api/bachelor-offerings?academicTerm=${term._id}`, coordinator);
      assert.equal(list.status, 200);
      assert.equal(list.data.offerings[0].project.code, "BP-001");
      assert.equal((await request(`/api/bachelor-offerings?academicTerm=${term._id}`, advisorUser)).status, 403);
      // The project cannot be deleted while it has an offering.
      assert.equal((await request(`/api/bachelor-projects/${project.id}`, administrator, undefined, "DELETE")).status, 409);
      assert.equal((await request(`/api/bachelor-offerings/${id}`, administrator, undefined, "DELETE")).status, 200);
      assert.equal(await BachelorOffering.countDocuments({ _id: id }), 0);
    });

    await check("an offering is added to the draft like a course, for one student only", async () => {
      const csProject = (await request("/api/bachelor-projects?search=BP-001", administrator)).data.projects[0];
      const dmetProject = await createProject({ code: "BP-004", title: "Audio scene detection", majors: ["DMET"], supervisor: { fullName: "Dr. Hany Fawzy" } });
      const draftProject = await createProject({ code: "BP-005", title: "Unpublished draft project", majors: ["CS"], supervisor: { fullName: "Dr. Lina Samir" } });
      const offering = await createOffering(csProject);
      await createOffering(dmetProject);
      const unpublished = await createOffering(draftProject, {}, false);

      const fixture = await scenario();
      // Offerings appear only once the project is taken this term.
      assert.deepEqual((await eligibleCourses(fixture)).data.bachelorOfferings, []);
      assert.equal((await addOffering(fixture, offering, 2)).status, 409);
      const planned = await scenario();
      assert.equal((await addProject(planned, coordinator, addBody(planned, { season: "SPRING" }))).status, 201);
      assert.equal((await addOffering(planned, offering, 2)).status, 409, "a project planned for Spring has no offering this Winter");

      assert.equal((await addProject(fixture)).status, 201);
      const listed = (await eligibleCourses(fixture)).data.bachelorOfferings;
      assert.deepEqual(listed.map((item) => item.code), ["BP-001"], "only published, CS-matching, free offerings");
      assert.deepEqual(listed[0].supervisor, { fullName: "Dr. Mona Salem", email: "mona.salem@guc.edu.eg" });
      assert.equal(listed[0].meetingsPerWeek, 2);
      assert.equal(listed[0].inDraft, false);
      for (const body of [{ academicTerm: String(term._id), bachelorOffering: "bad", version: 3 },
        { academicTerm: String(term._id), bachelorOffering: offering.id, version: "3" },
        { academicTerm: String(term._id), bachelorOffering: offering.id, version: 3, assignedStudent: "x" }]) {
        assert.equal((await request(offeringUrl(fixture), advisorUser, body)).status, 400);
      }
      assert.equal((await addOffering(fixture, unpublished, 3)).status, 409);
      assert.equal((await addOffering(fixture, { id: (await BachelorOffering.findOne({ bachelorProject: dmetProject.id })).id }, 3)).status, 409);
      assert.equal((await addOffering(fixture, offering, 2)).status, 409, "stale version");
      assert.equal((await addOffering(fixture, offering, 3, administrator)).status, 403);

      const added = await addOffering(fixture, offering, 3);
      assert.equal(added.status, 201, JSON.stringify(added.data));
      assert.equal(added.data.offering.inDraft, true);
      const saved = await read(fixture);
      assert.equal(String(saved.bachelorProject.offering), offering.id);
      assert.equal(String(saved.bachelorProject.offeringAddedBy), String(advisorUser._id));
      assert.equal(saved.version, 4);
      assert.equal(saved.registeredCreditHours, 0, "the project fills the allowance but adds no registered hours");
      assert.equal(saved.entries.length, 0);
      const seat = await BachelorOffering.findById(offering.id).lean();
      assert.equal(String(seat.assignedStudent), String(fixture.student._id));
      assert.equal((await eligibleCourses(fixture)).data.bachelorOfferings[0].inDraft, true);
      const details = (await request(`/api/advising-students/${fixture.student.studentId}`, advisorUser)).data.bachelorProject;
      assert.equal(details.selected.offering.code, "BP-001");
      assert.equal(details.canRemove, false);
      assert.equal((await addOffering(fixture, offering, 4)).status, 409, "one offering per draft");

      // Weekly schedule: the project appears as a course with supervisor meetings.
      const view = await request(`/api/schedules/${fixture.student.studentId}/current`, advisorUser);
      assert.equal(view.status, 200, JSON.stringify(view.data));
      const course = view.data.courses.find((item) => item.kind === "BACHELOR_PROJECT");
      assert.deepEqual({ code: course.code, creditHours: course.creditHours, supervisor: course.supervisor, meetingsPerWeek: course.meetingsPerWeek },
        { code: "BP-001", creditHours: 0, supervisor: "Dr. Mona Salem", meetingsPerWeek: 2 });
      const meetings = view.data.weeklyActivities.filter((activity) => activity.type === "MEETING");
      assert.deepEqual(meetings.map((m) => [m.dayName, m.startTime, m.room]), [["Sunday", "10:00", "C7.201"], ["Wednesday", "13:45", "To be arranged"]]);
      assert.ok(!view.data.daysOff.includes("Sunday"));

      // Another student cannot take the same project; the offering cannot be unpublished or deleted.
      const other = await scenario();
      assert.equal((await addProject(other)).status, 201);
      assert.deepEqual((await eligibleCourses(other)).data.bachelorOfferings, []);
      assert.equal((await addOffering(other, offering, 3)).status, 409);
      assert.equal((await request(`/api/bachelor-offerings/${offering.id}/publication`, administrator, { publicationStatus: "DRAFT" }, "PATCH")).status, 409);
      assert.equal((await request(`/api/bachelor-offerings/${offering.id}`, administrator, undefined, "DELETE")).status, 409);
      // The project cannot be removed while its offering is in the draft.
      const blocked = await removeProject(fixture, 4);
      assert.equal(blocked.status, 409);
      assert.match(blocked.data.message, /offering/);

      // Removing the offering frees its seat for another student.
      assert.equal((await removeOffering(fixture, 3)).status, 409, "stale version");
      const removed = await removeOffering(fixture, 4);
      assert.equal(removed.status, 200, JSON.stringify(removed.data));
      assert.equal((await read(fixture)).bachelorProject.offering, undefined);
      assert.equal((await BachelorOffering.findById(offering.id).lean()).assignedStudent, null);
      assert.equal((await removeOffering(fixture, 5)).status, 404);
      assert.equal((await removeProject(fixture, 5)).status, 200);

      // Two students racing for the same free project: exactly one gets it.
      const second = await scenario();
      assert.equal((await addProject(second)).status, 201);
      const results = await Promise.all([addOffering(other, offering, 3), addOffering(second, offering, 3, coordinator)]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      const winner = results[0].status === 201 ? other : second;
      assert.equal(String((await BachelorOffering.findById(offering.id).lean()).assignedStudent), String(winner.student._id));
      const loser = winner === other ? second : other;
      assert.equal((await read(loser)).bachelorProject.offering, undefined);
    });

    await check("Mongoose rejects invalid bachelor-project data", async () => {
      const base = { student: new mongoose.Types.ObjectId(), academicTerm: term._id, status: "DRAFT", version: 1 };
      const project = { season: "WINTER", addedBy: coordinator._id, addedAt: new Date() };
      await assert.rejects(new Schedule({ ...base, scheduleType: "STANDARD",
        standardScheduleTemplate: new mongoose.Types.ObjectId(), bachelorProject: project }).validate(), /bachelorProject/);
      await assert.rejects(new Schedule({ ...base, scheduleType: "ADVISING",
        bachelorProject: { ...project, season: "SUMMER" } }).validate(), /bachelorProject/);
      await assert.rejects(new Schedule({ ...base, scheduleType: "ADVISING",
        bachelorProject: { season: "WINTER" } }).validate(), /addedBy/);
      // A planned project leaves the draft's course count unrestricted; the
      // four-course limit for a project taken this term is enforced by the service.
      const five = [core1, core2, core3, huma1, huma2].map((target) => entryFor(target));
      await new Schedule({ ...base, scheduleType: "ADVISING", entries: five, bachelorProject: { ...project, season: "SPRING" } }).validate();
      const requestBase = { student: new mongoose.Types.ObjectId(), requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems: [{ course: core3.course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
        totalRequestedHours: 2, totalAllowedCreditHours: 26, totalCost: 1600,
        eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 24,
          resultingCreditHours: 26, maximumCreditHours: 27, eligible: true } };
      await assert.rejects(new ExtraHoursRequest({ ...requestBase, standardCreditHourAllowance: 24,
        bachelorProjectCompanion: true }).validate(), /bachelorProjectCompanion/);
      await new ExtraHoursRequest({ ...requestBase, standardCreditHourAllowance: 24 }).validate();
    });

    console.log(`${passed} requirement-60 checks passed (isolated MongoDB).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      await cleanIsolatedDatabase(databaseName);
    } catch (error) {
      console.error("Isolated test database cleanup failed:", error.message);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
  }
}

// The cluster user cannot drop databases, so every document is deleted and
// verified, then each collection is dropped (empty collections still count
// toward the cluster's collection limit). Only a suite-named database is touched.
async function cleanIsolatedDatabase(databaseName) {
  if (mongoose.connection.readyState !== 1 || mongoose.connection.name !== databaseName ||
      !/^devs1_r60_test_[a-f0-9]{20}$/.test(databaseName)) return;
  const results = await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  const remaining = (await Promise.all(Object.values(mongoose.models).map((model) => model.countDocuments({}))))
    .reduce((total, count) => total + count, 0);
  if (remaining) throw new Error(`${remaining} documents remain in ${databaseName}.`);
  const deleted = results.reduce((total, result) => total + result.deletedCount, 0);
  const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of collections) await mongoose.connection.db.dropCollection(name);
  console.log(`Cleaned ${deleted} documents and dropped ${collections.length} collections in ${databaseName}.`);
}

// Cleans a database left behind by an interrupted run:
// node scripts/tests/testSuiteReq60.js --clean devs1_r60_test_<id>
if (process.argv[2] === "--clean") {
  const databaseName = process.argv[3] || "";
  (async () => {
    assert.match(databaseName, /^devs1_r60_test_[a-f0-9]{20}$/);
    await mongoose.connect(process.env.TEST_MONGODB_URI || process.env.MONGODB_URI, { dbName: databaseName });
    try {
      await cleanIsolatedDatabase(databaseName);
    } finally {
      await mongoose.disconnect();
    }
  })().catch((error) => { console.error(error); process.exitCode = 1; });
}

if (process.argv[2] !== "--clean") {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
