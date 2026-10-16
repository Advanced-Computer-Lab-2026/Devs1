#!/usr/bin/env node
// Requirement 70: node scripts/tests/testSuiteReq70.js [--ui] [--integration].
// Controlled models exercise the real API without a network connection. The
// optional integration mode uses and removes only a uniquely named database.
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
  const databaseName = `devs1_req70_test_${randomUUID().replaceAll("-", "")}`;
  const originalSecret = process.env.JWT_SECRET;
  let restore;
  let server;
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
      console.log("Using controlled model responses. Real MongoDB persistence requires --integration.");
    }
    const save = async (Model, data) => {
      const document = new Model(data);
      await document.save();
      return document;
    };
    let nextUser = 0;
    const userFixture = (role, input = {}) => {
      nextUser += 1;
      return save(User, {
        username: `sample-eligibility-user-${nextUser}`,
        fullName: `Sample User ${nextUser}`,
        email: `eligibility.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture",
        role,
        ...input,
      });
    };
    const coordinator = await userFixture("COORDINATOR");
    const administrator = await userFixture("ADMINISTRATOR");
    const advisorUser = await userFixture("ADVISOR");
    const advisor = await save(Advisor, { user: advisorUser._id });
    const inactiveCoordinator = await userFixture("COORDINATOR", { accountStatus: "INACTIVE" });
    const inactiveAdvisorUser = await userFixture("ADVISOR", { accountStatus: "INACTIVE" });
    await save(Advisor, { user: inactiveAdvisorUser._id });
    const removedAdvisorUser = await userFixture("ADVISOR");
    await save(Advisor, { user: removedAdvisorUser._id, advisingSystemStatus: "REMOVED" });
    const nonMemberAdvisor = await userFixture("ADVISOR");
    const termFixture = (academicYear, season, offset = 0) => {
      const now = Date.now() + offset * 86400000;
      const day = 86400000;
      return save(AcademicTerm, {
        academicYear, season,
        termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 150 * day),
        teachingStartDate: new Date(now), teachingEndDate: new Date(now + 100 * day),
        registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
        advisingDeadline: new Date(now + 20 * day), wholeScheduleSwapDeadline: new Date(now + 20 * day),
      });
    };
    const term = await termFixture("2026/2027", "WINTER");
    const otherTerm = await termFixture("2026/2027", "SPRING", 180);
    const previousTerm = await termFixture("2025/2026", "SUMMER", -180);
    const nextTerm = await termFixture("2027/2028", "WINTER", 370);
    let nextCourse = 700;
    const courseFixture = (input = {}) => {
      nextCourse += 1;
      return save(Course, {
        code: `TEST ${nextCourse}`, name: `Sample Course ${nextCourse}`,
        courseType: "CORE", faculty: "MET", majors: ["CS"], recommendedSemester: 5,
        creditHours: 2, lectureHours: 2, offeringSeasons: ["WINTER", "SPRING"],
        ...input,
      });
    };
    const offeringFixture = (course, selectedTerm = term, input = {}) => save(CourseOffering, {
      course: course._id, academicTerm: selectedTerm._id, publicationStatus: "PUBLISHED",
      instructors: [{ fullName: "Dr. Sample Instructor", email: "sample.instructor@guc.edu.eg", role: "DOCTOR" }],
      eligibleGroups: [{ major: "CS", semester: 5, studyGroup: "1" }],
      groups: [{ type: "LECTURE", major: "CS", groupNumber: 1, day: "SUNDAY",
        startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, assignedStudentCount: 0 }],
      ...input,
    });
    const createOfferedCourse = async (faculty, courseInput = {}, offeringInput = {}, selectedTerm = term) => {
      const course = await courseFixture({ faculty, ...courseInput });
      const offering = await offeringFixture(course, selectedTerm, offeringInput);
      return { course, offering };
    };
    const recordFixture = (student, course, input = {}) => save(AcademicRecord, {
      student: student._id, course: course._id, academicTerm: previousTerm._id,
      status: "COMPLETED", grade: "B", creditHours: course.creditHours,
      ...input,
    });
    let nextStudent = 70000;
    const studentFixture = async ({ empty = false, pendingRemoval = false, ...input } = {}) => {
      nextStudent += 1;
      const user = await userFixture("STUDENT");
      const faculty = empty ? `EMPTY_${nextStudent}` : pendingRemoval ? `PENDING_${nextStudent}` : "MET";
      const student = await save(Student, {
        user: user._id, studentId: `90-${nextStudent}`, studentType: "ADVISING", major: "CS",
        currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", faculty,
        ...input,
      });
      const result = { student, user };
      if (pendingRemoval) {
        await createOfferedCourse(student.faculty);
        await createOfferedCourse(student.faculty, { offeringSeasons: ["SPRING"] }, {}, otherTerm);
        const { course } = await createOfferedCourse(student.faculty);
        await recordFixture(student, course, { status: "FAILED", grade: "F" });
        result.removal = await save(MandatoryCourseRemovalRequest, {
          student: student._id, advisor: advisor._id, course: course._id,
          reasonType: "MAKEUP_ELIGIBILITY", reason: "First makeup eligibility needs review.",
        });
        result.mandatoryCourse = course;
      }
      return result;
    };
    const scenario = () => studentFixture({ faculty: `SCENARIO_${nextStudent + 1}` });
    await createOfferedCourse("MET", { offeringSeasons: ["WINTER"] });
    await createOfferedCourse("MET", { offeringSeasons: ["SPRING"] }, {}, otherTerm);

    process.env.JWT_SECRET = randomUUID();
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const app = express();
    app.use(require("cors")());
    app.use(express.json());
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, actor = coordinator) => {
      const response = await fetch(`${baseUrl}${url}`, { headers: actor ? { Authorization: `Bearer ${token(actor)}` } : {} });
      return { status: response.status, data: await response.json() };
    };
    const eligible = (student, selectedTerm = term, actor = coordinator) =>
      request(`/api/advising-students/${student.studentId}/eligible-courses?academicTerm=${selectedTerm._id}`, actor);
    const courseIds = (response) => response.data.courses.map((course) => course.courseId);
    const readSnapshot = async () => {
      const rows = {};
      for (const model of Object.values(mongoose.models)) rows[model.modelName] = snapshot(await model.find().sort({ _id: 1 }).lean());
      return rows;
    };

    await check("authentication and persisted staff roles guard the eligible-course endpoint", async () => {
      const fixture = await scenario();
      for (const [actor, expected] of [[null, 401], [fixture.user, 403], [administrator, 403],
        [inactiveCoordinator, 403], [inactiveAdvisorUser, 403], [removedAdvisorUser, 403], [nonMemberAdvisor, 403],
        [{ _id: administrator._id, role: "COORDINATOR" }, 403], [{ _id: id(), role: "COORDINATOR" }, 403],
        [{ _id: coordinator._id, role: "ADVISOR" }, 403]]) {
        assert.equal((await eligible(fixture.student, term, actor)).status, expected);
      }
      // No assignment is created: both authorized staff roles can read this student.
      assert.equal((await eligible(fixture.student, term, advisorUser)).status, 200);
      assert.equal((await eligible(fixture.student)).status, 200);
    });
    await check("Joi rejects malformed student IDs, missing or malformed terms and unexpected query data", async () => {
      const fixture = await scenario();
      const url = `/api/advising-students/${fixture.student.studentId}/eligible-courses`;
      for (const query of ["", "?academicTerm=", "?academicTerm=invalid", "?academicTerm=null",
        `?academicTerm=${term._id}&unexpected=true`, `?academicTerm=${term._id}&academicTerm=${otherTerm._id}`,
        `?academicTerm[id]=${term._id}`]) {
        assert.equal((await request(`${url}${query}`)).status, 400);
      }
      assert.equal((await request(`/api/advising-students/invalid/eligible-courses?academicTerm=${term._id}`)).status, 400);
    });
    await check("missing terms and missing, normal or orphaned advising students are rejected", async () => {
      const fixture = await scenario();
      assert.equal((await eligible(fixture.student, { _id: id() })).status, 404);
      assert.equal((await eligible({ studentId: "99-99999" })).status, 404);
      const normal = await studentFixture({ studentType: "NORMAL", studyGroup: "1" });
      const orphan = await studentFixture({ user: id() });
      const invalidRole = await studentFixture({ user: administrator._id });
      for (const invalid of [normal, orphan, invalidRole]) assert.equal((await eligible(invalid.student)).status, 404);
      const inactive = await studentFixture({ enrollmentStatus: "INACTIVE" });
      inactive.user.accountStatus = "INACTIVE";
      await inactive.user.save();
      assert.equal((await eligible(inactive.student)).status, 200);
    });
    await check("the response contains sorted eligible courses for the selected published term and is read-only", async () => {
      const fixture = await scenario();
      const second = await createOfferedCourse(fixture.student.faculty, { code: "SORT 902" });
      const first = await createOfferedCourse(fixture.student.faculty, { code: "SORT 901" });
      const before = await readSnapshot();
      const response = await eligible(fixture.student);
      assert.equal(response.status, 200);
      assert.deepEqual(response.data.academicTerm, { id: String(term._id), academicYear: term.academicYear, season: term.season });
      assert.equal(response.data.studentId, fixture.student.studentId);
      assert.equal(response.data.currentSemester, 5);
      assert.equal(response.data.count, 2);
      assert.deepEqual(response.data.courses, [first, second].map(({ course, offering }) => ({
        courseId: String(course._id), courseOfferingId: String(offering._id), code: course.code,
        name: course.name, courseType: course.courseType, creditHours: course.creditHours, semester: 5,
      })));
      assert.deepEqual(await readSnapshot(), before);
    });
    await check("completed and passing courses are excluded while a current course remains academically eligible", async () => {
      const fixture = await scenario();
      for (const record of [{ status: "COMPLETED", grade: undefined }, { status: "FAILED", grade: "B" },
        { status: "COMPLETED", grade: "D", academicTerm: nextTerm._id }]) {
        const { course } = await createOfferedCourse(fixture.student.faculty);
        await recordFixture(fixture.student, course, record);
      }
      const current = await createOfferedCourse(fixture.student.faculty);
      await recordFixture(fixture.student, current.course, { status: "CURRENT", grade: "A", academicTerm: term._id });
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(current.course._id)]);
    });
    await check("all prerequisites require completed or passing attempts before the selected term", async () => {
      const fixture = await scenario();
      const prerequisite = await courseFixture({ faculty: fixture.student.faculty });
      const missing = await courseFixture({ faculty: fixture.student.faculty });
      const allowed = await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id] });
      await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id, missing._id] });
      await createOfferedCourse(fixture.student.faculty, { prerequisites: [id()] });
      await recordFixture(fixture.student, prerequisite, { status: "FAILED", grade: "F" });
      await recordFixture(fixture.student, prerequisite, { status: "COMPLETED", grade: "D", attemptType: "FIRST_MAKEUP" });
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(allowed.course._id)]);
    });
    await check("same-term, future, current and orphaned prerequisite attempts cannot unlock courses", async () => {
      const fixture = await scenario();
      for (const input of [
        { academicTerm: term._id }, { academicTerm: otherTerm._id }, { academicTerm: nextTerm._id },
        { status: "CURRENT", academicTerm: previousTerm._id }, { academicTerm: id() },
      ]) {
        const prerequisite = await courseFixture({ faculty: fixture.student.faculty });
        await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id] });
        await recordFixture(fixture.student, prerequisite, input);
      }
      await createOfferedCourse(fixture.student.faculty, { prerequisites: [id()] });
      const orphanPrerequisite = id();
      await createOfferedCourse(fixture.student.faculty, { prerequisites: [orphanPrerequisite] });
      await recordFixture(fixture.student, { _id: orphanPrerequisite, creditHours: 2 });
      assert.deepEqual(courseIds(await eligible(fixture.student)), []);
    });
    await check("earlier seasons and successful second makeups satisfy prerequisites for a later selected term", async () => {
      const fixture = await scenario();
      const firstPrerequisite = await courseFixture({ faculty: fixture.student.faculty });
      const secondPrerequisite = await courseFixture({ faculty: fixture.student.faculty });
      await recordFixture(fixture.student, firstPrerequisite, { academicTerm: term._id, status: "COMPLETED", grade: undefined });
      await recordFixture(fixture.student, secondPrerequisite, { academicTerm: term._id, status: "FAILED", grade: "F" });
      await recordFixture(fixture.student, secondPrerequisite, { academicTerm: term._id, grade: "C", attemptType: "SECOND_MAKEUP" });
      const allowed = await createOfferedCourse(fixture.student.faculty, {
        prerequisites: [firstPrerequisite._id, secondPrerequisite._id],
      }, {}, otherTerm);
      assert.deepEqual(courseIds(await eligible(fixture.student, otherTerm)), [String(allowed.course._id)]);
    });
    await check("publication, season, faculty, major and complete offering data restrict eligibility", async () => {
      const fixture = await scenario();
      const unrestrictedSeason = await createOfferedCourse(fixture.student.faculty, { offeringSeasons: [] });
      const allowed = await createOfferedCourse(fixture.student.faculty);
      for (const publicationStatus of ["DRAFT", "UNPUBLISHED", "CANCELLED"]) {
        await createOfferedCourse(fixture.student.faculty, {}, { publicationStatus });
      }
      await createOfferedCourse(fixture.student.faculty, { offeringSeasons: ["SPRING"] });
      await createOfferedCourse(`OTHER_${fixture.student.faculty}`);
      await createOfferedCourse(fixture.student.faculty, { majors: ["DMET"] });
      await createOfferedCourse(fixture.student.faculty, {}, { instructors: [] });
      await createOfferedCourse(fixture.student.faculty, {}, { groups: [] });
      await createOfferedCourse(fixture.student.faculty, { creditHours: 4, lectureHours: 2, tutorialHours: 2 });
      await createOfferedCourse(fixture.student.faculty, {}, { eligibleGroups: [] });
      await offeringFixture({ _id: id() });
      const noOffering = await courseFixture({ faculty: fixture.student.faculty });
      await offeringFixture(noOffering, otherTerm);
      const response = await eligible(fixture.student);
      assert.equal(response.status, 200);
      assert.deepEqual(new Set(courseIds(response)), new Set([String(unrestrictedSeason.course._id), String(allowed.course._id)]));
    });
    await check("semester progression uses matching offering cohorts and major-specific curriculum overrides", async () => {
      const fixture = await scenario();
      const earlier = await createOfferedCourse(fixture.student.faculty, { recommendedSemester: 3 }, {
        eligibleGroups: [{ major: "CS", semester: 3, studyGroup: "1" }],
      });
      const override = await createOfferedCourse(fixture.student.faculty, {
        recommendedSemester: 7, majorSemesters: [{ major: "CS", semester: 5 }],
      });
      const generic = await createOfferedCourse(fixture.student.faculty, {
        recommendedSemester: undefined, majors: [], courseType: "ELECTIVE",
      }, { eligibleGroups: [{ major: "CS", semester: 4, studyGroup: "1" }] });
      await createOfferedCourse(fixture.student.faculty, { recommendedSemester: 7 }, {
        eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
      });
      await createOfferedCourse(fixture.student.faculty, { recommendedSemester: 3 });
      await createOfferedCourse(fixture.student.faculty, {}, {
        eligibleGroups: [{ major: "DMET", semester: 5, studyGroup: "1" }],
        groups: [{ type: "LECTURE", major: "DMET", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45",
          room: "H1", maximumCapacity: 30, assignedStudentCount: 0 }],
      });
      const response = await eligible(fixture.student);
      assert.deepEqual(new Set(courseIds(response)), new Set([String(earlier.course._id), String(override.course._id), String(generic.course._id)]));
      assert.equal(response.data.courses.find((course) => course.courseId === String(generic.course._id)).semester, 4);
    });
    await check("mandatory candidates stay separate until an approved removal and rejected requests retain mandatory status", async () => {
      const fixture = await scenario();
      const approved = await createOfferedCourse(fixture.student.faculty);
      for (const [index, status] of [undefined, "PENDING", "REJECTED", "APPROVED"].entries()) {
        const course = status === "APPROVED" ? approved.course : (await createOfferedCourse(fixture.student.faculty)).course;
        await recordFixture(fixture.student, course, { status: index % 2 ? "UNATTENDED" : "FAILED", grade: index % 2 ? "FA" : "F" });
        if (status) await save(MandatoryCourseRemovalRequest, {
          student: fixture.student._id, course: course._id, advisor: advisor._id,
          reasonType: "MAKEUP_ELIGIBILITY", reason: "Makeup eligibility needs review.", status,
          ...(status !== "PENDING" ? { responseNote: "Eligibility reviewed.", decidedBy: coordinator._id, decidedAt: new Date() } : {}),
        });
      }
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(approved.course._id)]);
      const details = await request(`/api/advising-students/${fixture.student.studentId}`);
      assert.equal(details.status, 200);
      assert.equal(details.data.mandatoryCourses.candidates.length, 3);
      assert.equal(details.data.mandatoryCourses.removedByApproval[0].courseId, String(approved.course._id));
    });
    await check("viewing courses does not impose credit limits, seat availability or draft duplicate restrictions", async () => {
      const fixture = await scenario();
      fixture.student.gpa = 4.2;
      fixture.student.academicStanding = "PROBATION";
      await fixture.student.save();
      const full = await createOfferedCourse(fixture.student.faculty, {}, {
        groups: [{ type: "LECTURE", major: "CS", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45",
          room: "H1", maximumCapacity: 1, assignedStudentCount: 1 }],
      });
      await save(Schedule, {
        student: fixture.student._id, academicTerm: term._id, scheduleType: "ADVISING", status: "DRAFT", registeredCreditHours: 2,
        entries: [{ course: full.course._id, courseOffering: full.offering._id, creditHours: 2 }],
      });
      const before = await readSnapshot();
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(full.course._id)]);
      assert.deepEqual(await readSnapshot(), before);
    });
    await check("an empty result is successful and a database failure returns a generic error", async () => {
      const fixture = await studentFixture({ empty: true });
      const response = await eligible(fixture.student);
      assert.equal(response.status, 200);
      assert.equal(response.data.count, 0);
      assert.deepEqual(response.data.courses, []);
      const originalFind = CourseOffering.find;
      const originalError = console.error;
      try {
        CourseOffering.find = () => { throw new Error("Simulated private database failure"); };
        console.error = () => {};
        const failure = await eligible(fixture.student);
        assert.equal(failure.status, 500);
        assert.equal(failure.data.message, "Unable to load the student's eligible courses.");
        assert.ok(!JSON.stringify(failure.data).includes("private database"));
      } finally {
        CourseOffering.find = originalFind;
        console.error = originalError;
      }
      assert.equal((await eligible(fixture.student)).status, 200);
    });

    if (process.argv.includes("--ui")) {
      const { runEligibleAdvisingCoursesUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteEligibleAdvisingCourses.mjs")));
      await runEligibleAdvisingCoursesUi({ baseUrl, coordinator, advisorUser, administrator, studentFixture, term, otherTerm, token, check });
    }
    console.log(`${passed} requirement-70 checks passed (${integration ? "isolated MongoDB" : "controlled models"}).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (restore) restore();
    if (integration && mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName && /^devs1_req70_test_[a-f0-9]{32}$/.test(databaseName)) {
      await mongoose.connection.dropDatabase();
      console.log(`Removed isolated test database: ${databaseName}`);
    }
    await mongoose.disconnect();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
