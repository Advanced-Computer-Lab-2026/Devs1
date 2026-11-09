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
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const { installControlledModels } = require("./req69TestDatabase");
const { connectOwnedDatabase, initializeOwnedDatabase, cleanupOwnedDatabase } = require("./req70TestDatabase");
const { getEligibleAdvisingCourses, getAdvisingCourseSlots } = require("../../src/services/advisingStudentService");
const { GRADE_POINTS } = require("../../src/services/gpaService");

const id = () => new mongoose.Types.ObjectId();
const snapshot = (value) => JSON.parse(JSON.stringify(value));
const bounded = async (operation, label, milliseconds = 30000) => {
  let timeout;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`${label} exceeded ${milliseconds} ms.`)), milliseconds);
    })]);
  } finally { clearTimeout(timeout); }
};
const closeServer = async (server) => {
  if (!server) return;
  const closing = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  server.closeIdleConnections();
  try { await bounded(closing, "Test API shutdown", 10000); }
  finally { server.closeAllConnections(); }
};
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};

async function run() {
  const integration = process.argv.includes("--integration");
  const databaseName = `devs1_req70_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const originalSecret = process.env.JWT_SECRET;
  const originalMaxTimeMS = mongoose.get("maxTimeMS");
  let restore;
  let server;
  let ownership;
  let testError;
  try {
    mongoose.set("maxTimeMS", 10000);
    if (integration) {
      const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
      assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
      ownership = await connectOwnedDatabase(uri, databaseName);
      await initializeOwnedDatabase(ownership);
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
      const number = ++nextUser;
      return save(User, {
        username: `sample-eligibility-user-${number}`,
        fullName: `Sample User ${number}`,
        email: `eligibility.user.${number}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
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
      const number = ++nextCourse;
      return save(Course, {
        code: `TEST ${number}`, name: `Sample Course ${number}`,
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
      const number = ++nextStudent;
      const user = await userFixture("STUDENT");
      const faculty = empty ? `EMPTY_${number}` : pendingRemoval ? `PENDING_${number}` : "MET";
      const student = await save(Student, {
        user: user._id, studentId: `90-${number}`, studentType: "ADVISING", major: "CS",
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
    app.use(express.json({ limit: "5mb" }));
    mountApiRoutes(app);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, actor = coordinator, headers) => {
      const response = await fetch(`${baseUrl}${url}`, { signal: AbortSignal.timeout(45000), headers: headers || (actor ? { Authorization: `Bearer ${token(actor)}` } : {}) });
      return { status: response.status, data: await response.json() };
    };
    const eligible = (student, selectedTerm = term, actor = coordinator) =>
      request(`/api/advising-students/${student.studentId}/eligible-courses?academicTerm=${selectedTerm._id}`, actor);
    const courseSlots = (student, offering, selectedTerm = term, actor = coordinator) =>
      request(`/api/advising-students/${student.studentId}/eligible-courses/${offering._id}/slots?academicTerm=${selectedTerm._id}`, actor);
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
    await check("Requirement 75 shows this student's eligible lecture, tutorial and lab slots with live remaining capacity", async () => {
      const fixture = await scenario();
      const offering = await createOfferedCourse(fixture.student.faculty, {
        code: "REQ75 901", name: "Slot visibility course", creditHours: 6,
        lectureHours: 2, tutorialHours: 2, labHours: 2, majors: ["CS", "DMET"],
      }, {
        eligibleGroups: [
          { major: "CS", semester: 5, studyGroup: "1" },
          { major: "DMET", semester: 5, studyGroup: "1" },
        ],
        groups: [
          { type: "LECTURE", major: "CS", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 15, assignedStudentCount: 12 },
          { type: "TUTORIAL", major: "CS", groupNumber: 1, lectureGroupNumber: 1, day: "MONDAY", startTime: "10:00", endTime: "11:30", room: "c2.101", maximumCapacity: 15, assignedStudentCount: 14 },
          { type: "LAB", major: "CS", groupNumber: 1, day: "TUESDAY", startTime: "11:45", endTime: "13:15", room: "c2.102", maximumCapacity: 15, assignedStudentCount: 15 },
          { type: "LECTURE", major: "DMET", groupNumber: 1, day: "WEDNESDAY", startTime: "08:15", endTime: "09:45", room: "H2", maximumCapacity: 18, assignedStudentCount: 4 },
          { type: "TUTORIAL", major: "DMET", groupNumber: 1, lectureGroupNumber: 1, day: "THURSDAY", startTime: "10:00", endTime: "11:30", room: "d2.101", maximumCapacity: 18, assignedStudentCount: 3 },
          { type: "LAB", major: "DMET", groupNumber: 1, day: "SATURDAY", startTime: "11:45", endTime: "13:15", room: "d2.102", maximumCapacity: 18, assignedStudentCount: 2 },
        ],
      });
      const before = await readSnapshot();
      for (const actor of [advisorUser, coordinator]) {
        const response = await courseSlots(fixture.student, offering.offering, term, actor);
        assert.equal(response.status, 200, JSON.stringify(response.data));
        assert.deepEqual(response.data.course, {
          courseId: String(offering.course._id),
          courseOfferingId: String(offering.offering._id),
          code: "REQ75 901",
          name: "Slot visibility course",
          lectureHours: 2,
          tutorialHours: 2,
          labHours: 2,
        });
        assert.deepEqual(response.data.groups.map((group) => ({
          type: group.type,
          major: group.major,
          groupNumber: group.groupNumber,
          lectureGroupNumber: group.lectureGroupNumber,
          day: group.day,
          remainingCapacity: group.remainingCapacity,
        })), [
          { type: "LECTURE", major: "CS", groupNumber: 1, lectureGroupNumber: null, day: "SUNDAY", remainingCapacity: 3 },
          { type: "TUTORIAL", major: "CS", groupNumber: 1, lectureGroupNumber: 1, day: "MONDAY", remainingCapacity: 1 },
          { type: "LAB", major: "CS", groupNumber: 1, lectureGroupNumber: null, day: "TUESDAY", remainingCapacity: 0 },
        ]);
      }
      assert.deepEqual(await readSnapshot(), before);
    });
    await check("Requirement 75 restricts slot details to active advising staff and the student's eligible published offerings", async () => {
      const fixture = await scenario();
      const offering = await createOfferedCourse(fixture.student.faculty);
      for (const [actor, expected] of [[null, 401], [fixture.user, 403], [administrator, 403],
        [inactiveCoordinator, 403], [inactiveAdvisorUser, 403], [removedAdvisorUser, 403], [nonMemberAdvisor, 403]]) {
        assert.equal((await courseSlots(fixture.student, offering.offering, term, actor)).status, expected);
      }
      const otherStudent = await studentFixture();
      const otherStudentOffering = await createOfferedCourse(otherStudent.student.faculty);
      assert.equal((await courseSlots(fixture.student, otherStudentOffering.offering)).status, 404);
      const otherTermOffering = await createOfferedCourse(fixture.student.faculty, { offeringSeasons: ["SPRING"] }, {}, otherTerm);
      assert.equal((await courseSlots(fixture.student, otherTermOffering.offering)).status, 404);
      const unpublished = await createOfferedCourse(fixture.student.faculty, {}, { publicationStatus: "DRAFT" });
      assert.equal((await courseSlots(fixture.student, unpublished.offering)).status, 404);
      assert.equal((await request(`/api/advising-students/${fixture.student.studentId}/eligible-courses/bad/slots?academicTerm=${term._id}`)).status, 400);
      assert.equal((await request(`/api/advising-students/${fixture.student.studentId}/eligible-courses/${offering.offering._id}/slots`)).status, 400);
      await assert.rejects(getAdvisingCourseSlots(
        { id: String(coordinator._id), role: "COORDINATOR" }, fixture.student.studentId, String(term._id), "invalid"
      ), { statusCode: 400 });
    });
    await check("Requirement 75 keeps slot details available for a course already selected in this student's draft", async () => {
      const fixture = await scenario();
      const offering = await createOfferedCourse(fixture.student.faculty);
      await save(Schedule, {
        student: fixture.student._id,
        academicTerm: term._id,
        scheduleType: "ADVISING",
        status: "DRAFT",
        entries: [{ course: offering.course._id, courseOffering: offering.offering._id, creditHours: offering.course.creditHours }],
      });
      const selected = await eligible(fixture.student);
      assert.equal(selected.status, 200);
      assert.equal(selected.data.selectedCourses[0].courseOfferingId, String(offering.offering._id));
      assert.equal(selected.data.selectedCourses[0].code, offering.course.code);
      const before = await readSnapshot();
      const response = await courseSlots(fixture.student, offering.offering);
      assert.equal(response.status, 200);
      assert.equal(response.data.groups.length, 1);
      assert.equal(response.data.groups[0].type, "LECTURE");
      assert.equal(response.data.groups[0].remainingCapacity, 30);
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

    await check("expired, malformed, tampered and incorrectly prefixed tokens are rejected", async () => {
      const fixture = await scenario();
      const url = `/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${term._id}`;
      const valid = token(coordinator);
      const expired = jwt.sign({ id: String(coordinator._id), role: coordinator.role }, process.env.JWT_SECRET, { expiresIn: -1 });
      const foreign = jwt.sign({ id: String(coordinator._id), role: coordinator.role }, randomUUID());
      for (const authorization of ["Bearer", "Bearer ", "Basic abc", `bearer ${valid}`, "Bearer malformed",
        `Bearer ${expired}`, `Bearer ${foreign}`, `Bearer ${valid.slice(0, -8)}modified`]) {
        assert.equal((await request(url, null, { Authorization: authorization })).status, 401, authorization.split(" ")[0]);
      }
      assert.equal((await eligible(fixture.student)).status, 200);
    });
    await check("direct service callers cannot bypass staff, student-ID or academic-term validation", async () => {
      const fixture = await scenario();
      const viewer = { id: String(coordinator._id), role: coordinator.role };
      for (const invalid of [undefined, {}, { ...viewer, role: "STUDENT" }, { ...viewer, role: "ADMINISTRATOR" }]) {
        await assert.rejects(getEligibleAdvisingCourses(invalid, fixture.student.studentId, String(term._id)), { statusCode: 403 });
      }
      for (const invalid of [undefined, null, "", "90-1234", "90-123456", " 90-12345", "90-12345 ", "<script>"]) {
        await assert.rejects(getEligibleAdvisingCourses(viewer, invalid, String(term._id)), { statusCode: 400 });
      }
      for (const invalid of [undefined, null, "", 123, [], {}, "z".repeat(24), "a".repeat(23), "a".repeat(25)]) {
        await assert.rejects(getEligibleAdvisingCourses(viewer, fixture.student.studentId, invalid), { statusCode: 400 });
      }
    });
    await check("query validation rejects coercion, operators and extra scheduling filters", async () => {
      const fixture = await scenario();
      const url = `/api/advising-students/${fixture.student.studentId}/eligible-courses`;
      for (const value of ["null", "undefined", "true", "false", "0", "[]", "{}", "a".repeat(23), "a".repeat(25), "z".repeat(24), ` ${term._id}`]) {
        assert.equal((await request(`${url}?academicTerm=${encodeURIComponent(value)}`)).status, 400, value);
      }
      for (const field of ["studentId", "user", "role", "major", "semester", "courseOffering", "status", "page", "limit", "$where"]) {
        assert.equal((await request(`${url}?academicTerm=${term._id}&${encodeURIComponent(field)}=test`)).status, 400, field);
      }
      for (const query of [`academicTerm[]=${term._id}`, `academicTerm[$ne]=${term._id}`, `academicTerm=${term._id}&academicTerm=${term._id}`]) {
        assert.equal((await request(`${url}?${query}`)).status, 400, query);
      }
      assert.equal((await request(`${url}?academicTerm=${String(term._id).toUpperCase()}`)).status, 200);
      assert.equal((await request(`${url}?academicTerm=${"0".repeat(24)}`)).status, 404);
    });
    await check("both staff roles can view another Advisor's assigned student without altering assignments", async () => {
      const fixture = await scenario();
      const otherAdvisorUser = await userFixture("ADVISOR");
      const otherAdvisor = await save(Advisor, { user: otherAdvisorUser._id });
      const assignment = await save(AdvisorAssignment, { student: fixture.student._id, advisor: otherAdvisor._id, assignedBy: coordinator._id });
      const before = snapshot(await AdvisorAssignment.findById(assignment._id).lean());
      for (const actor of [advisorUser, coordinator, otherAdvisorUser]) assert.equal((await eligible(fixture.student, term, actor)).status, 200);
      assert.deepEqual(snapshot(await AdvisorAssignment.findById(assignment._id).lean()), before);
    });
    await check("all documented passing grades unlock prerequisites and completed courses remain excluded", async () => {
      const fixture = await scenario();
      const expected = [];
      for (const grade of Object.keys(GRADE_POINTS).filter((value) => !["F", "FA"].includes(value))) {
        const prerequisite = await createOfferedCourse(fixture.student.faculty);
        await recordFixture(fixture.student, prerequisite.course, { status: "FAILED", grade });
        const course = await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite.course._id] });
        expected.push(String(course.course._id));
      }
      const response = await eligible(fixture.student);
      assert.equal(response.status, 200);
      assert.deepEqual(new Set(courseIds(response)), new Set(expected));
    });
    await check("inherited object property names and unknown grades never count as passing prerequisites or completed courses", async () => {
      const fixture = await scenario();
      const expected = [];
      const grades = [...new Set([...Object.getOwnPropertyNames(Object.prototype), "F", "FA", "UNKNOWN", "b", " B+unknown ", "", null, undefined])];
      for (const grade of grades) {
        const prerequisite = await createOfferedCourse(fixture.student.faculty);
        await recordFixture(fixture.student, prerequisite.course, { status: "DROPPED", grade });
        await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite.course._id] });
        expected.push(String(prerequisite.course._id));
      }
      const response = await eligible(fixture.student);
      assert.equal(response.status, 200);
      assert.deepEqual(new Set(courseIds(response)), new Set(expected));
    });
    await check("all academic-record statuses distinguish current attempts from explicit completion or passing grades", async () => {
      const fixture = await scenario();
      const expected = [];
      for (const status of AcademicRecord.schema.path("status").enumValues) {
        const prerequisite = await courseFixture({ faculty: fixture.student.faculty });
        const candidate = await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id] });
        await recordFixture(fixture.student, prerequisite, { status, grade: "D" });
        if (status !== "CURRENT") expected.push(String(candidate.course._id));
      }
      const explicit = await courseFixture({ faculty: fixture.student.faculty });
      const candidate = await createOfferedCourse(fixture.student.faculty, { prerequisites: [explicit._id] });
      await recordFixture(fixture.student, explicit, { status: "COMPLETED", grade: undefined });
      expected.push(String(candidate.course._id));
      assert.deepEqual(new Set(courseIds(await eligible(fixture.student))), new Set(expected));
    });
    await check("same-term first and second makeup passes cannot satisfy a prerequisite for that same term", async () => {
      const fixture = await scenario();
      for (const attemptType of AcademicRecord.schema.path("attemptType").enumValues) {
        const prerequisite = await courseFixture({ faculty: fixture.student.faculty });
        await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id] });
        await recordFixture(fixture.student, prerequisite, { academicTerm: term._id, attemptType, grade: "B" });
      }
      assert.deepEqual(courseIds(await eligible(fixture.student)), []);
    });
    await check("season order and academic-year boundaries use the selected term rather than fixture creation order", async () => {
      const summer = await termFixture("2026/2027", "SUMMER", 280);
      const fixture = await scenario();
      const springPrerequisite = await courseFixture({ faculty: fixture.student.faculty });
      const summerPrerequisite = await courseFixture({ faculty: fixture.student.faculty });
      await recordFixture(fixture.student, springPrerequisite, { academicTerm: otherTerm._id, attemptType: "SECOND_MAKEUP" });
      await recordFixture(fixture.student, summerPrerequisite, { academicTerm: summer._id, attemptType: "FIRST_MAKEUP" });
      const summerCandidate = await createOfferedCourse(fixture.student.faculty, {
        offeringSeasons: ["SUMMER"], prerequisites: [springPrerequisite._id],
      }, {}, summer);
      await createOfferedCourse(fixture.student.faculty, {
        offeringSeasons: ["SUMMER"], prerequisites: [summerPrerequisite._id],
      }, {}, summer);
      const nextYearCandidate = await createOfferedCourse(fixture.student.faculty, {
        offeringSeasons: ["WINTER"], prerequisites: [springPrerequisite._id, summerPrerequisite._id],
      }, {}, nextTerm);
      assert.deepEqual(courseIds(await eligible(fixture.student, summer)), [String(summerCandidate.course._id)]);
      assert.deepEqual(courseIds(await eligible(fixture.student, nextTerm)), [String(nextYearCandidate.course._id)]);
      assert.deepEqual(courseIds(await eligible(fixture.student, otherTerm)), []);
    });
    await check("a later failed retake does not erase an earlier passing prerequisite", async () => {
      const fixture = await scenario();
      const prerequisite = await courseFixture({ faculty: fixture.student.faculty });
      const candidate = await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id, prerequisite._id] });
      await recordFixture(fixture.student, prerequisite, { grade: "D", attemptType: "FIRST_MAKEUP" });
      await recordFixture(fixture.student, prerequisite, { status: "FAILED", grade: "F", attemptType: "SECOND_MAKEUP" });
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(candidate.course._id)]);
    });
    await check("another student's pass or approved removal cannot affect this student's eligibility", async () => {
      const fixture = await scenario();
      const other = await studentFixture({ faculty: fixture.student.faculty });
      const prerequisite = await courseFixture({ faculty: fixture.student.faculty });
      await createOfferedCourse(fixture.student.faculty, { prerequisites: [prerequisite._id] });
      await recordFixture(other.student, prerequisite);
      const mandatory = await createOfferedCourse(fixture.student.faculty);
      await recordFixture(fixture.student, mandatory.course, { status: "FAILED", grade: "F" });
      await recordFixture(other.student, mandatory.course, { status: "FAILED", grade: "F" });
      await save(MandatoryCourseRemovalRequest, {
        student: other.student._id, course: mandatory.course._id, advisor: advisor._id, reasonType: "MAKEUP_ELIGIBILITY",
        reason: "Another student's makeup review.", status: "APPROVED", responseNote: "Approved for the other student.",
        decidedBy: coordinator._id, decidedAt: new Date(),
      });
      assert.deepEqual(courseIds(await eligible(fixture.student)), []);
      assert.equal((await eligible(other.student)).data.courses.length, 2);
    });
    await check("semester progression includes exact and earlier curriculum semesters across every supported student semester", async () => {
      for (let semester = 1; semester <= 10; semester += 1) {
        const fixture = await studentFixture({ faculty: `BOUNDARY_${semester}`, currentSemester: semester });
        const expected = [];
        for (const courseSemester of [...new Set([1, semester, Math.min(10, semester + 1)])]) {
          const candidate = await createOfferedCourse(fixture.student.faculty, { recommendedSemester: courseSemester }, {
            eligibleGroups: [{ major: "CS", semester: courseSemester, studyGroup: "1" }],
          });
          if (courseSemester <= semester) expected.push(String(candidate.course._id));
        }
        const response = await eligible(fixture.student);
        assert.equal(response.status, 200);
        assert.equal(response.data.currentSemester, semester);
        assert.deepEqual(new Set(courseIds(response)), new Set(expected));
      }
    });
    await check("DMET curriculum overrides and shared offerings use the student's own major", async () => {
      const fixture = await studentFixture({ faculty: "DMET_BOUNDARY", major: "DMET", currentSemester: 5 });
      const group = { type: "LECTURE", major: "DMET", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45",
        room: "H1", maximumCapacity: 30, assignedStudentCount: 0 };
      const offering = { eligibleGroups: [{ major: "DMET", semester: 5, studyGroup: "1" }], groups: [group] };
      const allowed = await createOfferedCourse(fixture.student.faculty, {
        majors: ["CS", "DMET"], recommendedSemester: 7, majorSemesters: [{ major: "DMET", semester: 5 }, { major: "CS", semester: 7 }],
      }, offering);
      await createOfferedCourse(fixture.student.faculty, { majors: ["CS"], recommendedSemester: 5 }, offering);
      await createOfferedCourse(fixture.student.faculty, { majors: ["DMET"], recommendedSemester: 5 }, {});
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(allowed.course._id)]);
    });
    await check("selecting a future term never advances the recorded semester or borrows other-term offerings", async () => {
      const fixture = await scenario();
      const current = await createOfferedCourse(fixture.student.faculty);
      const future = await createOfferedCourse(fixture.student.faculty, { recommendedSemester: 5 }, {}, nextTerm);
      await createOfferedCourse(fixture.student.faculty, { recommendedSemester: 6 }, {
        eligibleGroups: [{ major: "CS", semester: 6, studyGroup: "1" }],
      }, nextTerm);
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(current.course._id)]);
      assert.deepEqual(courseIds(await eligible(fixture.student, nextTerm)), [String(future.course._id)]);
      assert.deepEqual(courseIds(await eligible(fixture.student, previousTerm)), []);
    });
    await check("duplicate cohort rows do not duplicate eligible courses and different study groups remain valid", async () => {
      const fixture = await scenario();
      const candidate = await createOfferedCourse(fixture.student.faculty, {}, {
        eligibleGroups: [{ major: "CS", semester: 5, studyGroup: "7" }, { major: "CS", semester: 5, studyGroup: "7" }],
        groups: [{ type: "LECTURE", major: "CS", groupNumber: 7, day: "SUNDAY", startTime: "08:15", endTime: "09:45",
          room: "H1", maximumCapacity: 30, assignedStudentCount: 0 }],
      });
      fixture.student.studyGroup = "99";
      await fixture.student.save();
      const response = await eligible(fixture.student);
      assert.equal(response.data.count, 1);
      assert.deepEqual(courseIds(response), [String(candidate.course._id)]);
    });
    await check("each fresh eligibility read rechecks publication and persisted semester progression", async () => {
      const fixture = await scenario();
      const candidate = await createOfferedCourse(fixture.student.faculty);
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(candidate.course._id)]);
      candidate.offering.publicationStatus = "UNPUBLISHED";
      await candidate.offering.save();
      assert.deepEqual(courseIds(await eligible(fixture.student)), []);
      candidate.offering.publicationStatus = "PUBLISHED";
      await candidate.offering.save();
      fixture.student.currentSemester = 4;
      await fixture.student.save();
      assert.deepEqual(courseIds(await eligible(fixture.student)), []);
      fixture.student.currentSemester = 5;
      await fixture.student.save();
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(candidate.course._id)]);
    });
    await check("all timetable components must be published consistently before a course is shown", async () => {
      const fixture = await scenario();
      const base = { major: "CS", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45", maximumCapacity: 30, assignedStudentCount: 0 };
      const complete = await createOfferedCourse(fixture.student.faculty, { creditHours: 6, lectureHours: 2, tutorialHours: 2, labHours: 2 }, {
        groups: [{ ...base, type: "LECTURE", room: "H1" },
          { ...base, type: "TUTORIAL", lectureGroupNumber: 1, day: "MONDAY", room: "c2.101" },
          { ...base, type: "LAB", day: "TUESDAY", room: "c2.101" }],
      });
      await createOfferedCourse(fixture.student.faculty, { creditHours: 6, lectureHours: 2, tutorialHours: 2, labHours: 2 }, {
        groups: [{ ...base, type: "LECTURE", room: "H1" }, { ...base, type: "TUTORIAL", lectureGroupNumber: 1, day: "MONDAY", room: "c2.101" }],
      });
      assert.deepEqual(courseIds(await eligible(fixture.student)), [String(complete.course._id)]);
    });
    await check("parallel staff reads remain deterministic and leave every persisted collection unchanged", async () => {
      const fixture = await scenario();
      await createOfferedCourse(fixture.student.faculty);
      const expected = (await eligible(fixture.student)).data;
      const before = await readSnapshot();
      const results = await Promise.allSettled(Array.from({ length: 24 }, (_, index) => eligible(fixture.student, term, index % 2 ? coordinator : advisorUser)));
      for (const result of results) {
        assert.equal(result.status, "fulfilled", result.reason?.message);
        assert.equal(result.value.status, 200);
        assert.deepEqual(result.value.data, expected);
      }
      assert.deepEqual(await readSnapshot(), before);
    });
    await check("Mongoose rejects invalid academic records, course hours, semesters and offering status before persistence", async () => {
      const fixture = await scenario();
      const candidate = await courseFixture({ faculty: fixture.student.faculty });
      const invalidDocuments = [
        new AcademicRecord({ student: fixture.student._id, course: candidate._id, academicTerm: previousTerm._id, status: "INVALID", creditHours: 2 }),
        new AcademicRecord({ student: fixture.student._id, course: candidate._id, academicTerm: previousTerm._id, status: "COMPLETED", creditHours: -1 }),
        new AcademicRecord({ student: fixture.student._id, course: candidate._id, status: "COMPLETED", creditHours: 2 }),
        new Course({ code: "INVALID 1", name: "Invalid credits", courseType: "CORE", creditHours: 3, lectureHours: 2 }),
        new Course({ code: "INVALID 2", name: "Invalid semester", courseType: "CORE", creditHours: 2, lectureHours: 2, recommendedSemester: 11 }),
        new CourseOffering({ course: candidate._id, academicTerm: term._id, publicationStatus: "INVALID" }),
      ];
      const before = await readSnapshot();
      for (const document of invalidDocuments) await assert.rejects(document.save(), { name: "ValidationError" });
      assert.deepEqual(await readSnapshot(), before);
    });
    await check("failures in history and term lookups preserve generic API errors and recover on retry", async () => {
      const fixture = await scenario();
      for (const [model, method] of [[AcademicRecord, "find"], [AcademicTerm, "findById"], [MandatoryCourseRemovalRequest, "find"], [Schedule, "findOne"]]) {
        const original = model[method];
        const originalError = console.error;
        try {
          model[method] = () => { throw new Error(`Private ${model.modelName} database detail`); };
          console.error = () => {};
          const response = await eligible(fixture.student);
          assert.equal(response.status, 500);
          assert.deepEqual(response.data, { message: "Unable to load the student's eligible courses." });
        } finally {
          model[method] = original;
          console.error = originalError;
        }
        assert.equal((await eligible(fixture.student)).status, 200);
      }
    });

    if (integration) {
      await check("real MongoDB enforces one published offering per course and term", async () => {
        const fixture = await scenario();
        const candidate = await createOfferedCourse(fixture.student.faculty);
        const indexes = await CourseOffering.collection.indexes();
        assert.ok(indexes.some((index) => index.unique && index.key.course === 1 && index.key.academicTerm === 1));
        const before = snapshot(await CourseOffering.find().sort({ _id: 1 }).lean());
        await assert.rejects(offeringFixture(candidate.course), { code: 11000 });
        assert.deepEqual(snapshot(await CourseOffering.find().sort({ _id: 1 }).lean()), before);
      });
    }

    if (process.argv.includes("--ui")) {
      const { runEligibleAdvisingCoursesUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteEligibleAdvisingCourses.mjs")));
      await runEligibleAdvisingCoursesUi({ baseUrl, coordinator, advisorUser, administrator, studentFixture, term, otherTerm, token, check });
    }
    console.log(`${passed} requirement-70 checks passed (${integration ? "isolated MongoDB" : "controlled models"}).`);
  } catch (error) {
    testError = error;
  } finally {
    const cleanupErrors = [];
    try { await closeServer(server); } catch (error) { cleanupErrors.push(error); }
    try { if (restore) restore(); } catch (error) { cleanupErrors.push(error); }
    try { if (integration) await cleanupOwnedDatabase(ownership); } catch (error) { cleanupErrors.push(error); }
    try { await bounded(mongoose.disconnect(), "MongoDB disconnect"); } catch (error) { cleanupErrors.push(error); }
    mongoose.set("maxTimeMS", originalMaxTimeMS);
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    if (testError && cleanupErrors.length) throw new AggregateError([testError, ...cleanupErrors], "Requirement 70 and cleanup both failed.");
    if (testError) throw testError;
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "Requirement 70 cleanup failed.");
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
