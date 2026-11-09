/* eslint-disable no-console */
// Shared fixtures for the Requirement 40/46/48 suites. Everything runs in an
// in-memory MongoDB replica set (transactions need one); the configured
// Atlas database is never used.
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

process.env.JWT_SECRET = process.env.JWT_SECRET_TEST || "slot-change-suite-secret";

const AcademicTerm = require("../../../src/models/AcademicTerm");
const Course = require("../../../src/models/Course");
const CourseOffering = require("../../../src/models/CourseOffering");
const User = require("../../../src/models/User");
const Student = require("../../../src/models/Student");
const Advisor = require("../../../src/models/Advisor");
const AdvisorAssignment = require("../../../src/models/AdvisorAssignment");
const Schedule = require("../../../src/models/Schedule");
const SlotChangeRequest = require("../../../src/models/SlotChangeRequest");
const mountApiRoutes = require("../../../src/routes");

const DAY = 24 * 60 * 60 * 1000;
let replSet;

const startDb = async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replSet.getUri("slot_change_suite"));
  // Finish auto-index creation before seed() drops this disposable database.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
};

const stopDb = async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
};

// The in-memory database's address, for other processes in a test.
const getDbUri = () => replSet.getUri("slot_change_suite");

// Drops this process's connection and connects again to the same database,
// as a restarted server would.
const reconnectDb = async () => {
  await mongoose.disconnect();
  await mongoose.connect(getDbUri());
};

const buildApp = () => {
  const app = express();
  app.use(express.json());
  mountApiRoutes(app);
  return app;
};

const bearer = (viewer) => `Bearer ${jwt.sign(viewer, process.env.JWT_SECRET)}`;

const lecture = (groupNumber, day, extra = {}) => ({
  type: "LECTURE", major: "CS", groupNumber, day, startTime: "08:15", endTime: "09:45",
  room: "H1", maximumCapacity: 10, assignedStudentCount: 5, ...extra,
});
const tutorial = (groupNumber, lectureGroupNumber, day, extra = {}) => ({
  type: "TUTORIAL", major: "CS", groupNumber, lectureGroupNumber, day, startTime: "10:00",
  endTime: "11:30", room: "c2.101", maximumCapacity: 10, assignedStudentCount: 5, ...extra,
});

/*
 * Each student's advising schedule (Ready for Student Review by default):
 *   CSEN 501 lecture 1 (Mon 08:15)  - alternatives: L2 Tue (9/10), L3 Wed (full), L4 Thu (clashes with CSEN 502)
 *   CSEN 502 lecture 1 (Thu 08:15)
 *   CSEN 503 lecture 1 + tutorial 1 - tutorial alternatives T2 (same lecture), T3 (lecture 2)
 *   CSEN 504 lecture 1 (two weekly rows) - alternative L2 (two rows)
 * CSEN 505 is offered but not in the schedule.
 */
const seed = async ({ scheduleStatus = "READY_FOR_STUDENT_REVIEW", deadlineOffsetDays = 10 } = {}) => {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([Course, CourseOffering, Schedule, Student, User, AcademicTerm].map((model) => model.syncIndexes()));
  const now = Date.now();
  const term = await AcademicTerm.create({
    academicYear: "2026/2027", season: "WINTER",
    termStartDate: new Date(now - 30 * DAY), termEndDate: new Date(now + 90 * DAY),
    teachingStartDate: new Date(now - 20 * DAY), teachingEndDate: new Date(now + 80 * DAY),
    registrationStartDate: new Date(now - 60 * DAY), registrationEndDate: new Date(now - 31 * DAY),
    advisingStartDate: new Date(now - 40 * DAY), advisingDeadline: new Date(now + deadlineOffsetDays * DAY),
    wholeScheduleSwapDeadline: new Date(now + 20 * DAY),
  });
  const course = (code, hours = {}) => {
    const { lectureHours = 2, tutorialHours = 0, labHours = 0 } = hours;
    return Course.create({
      code, name: `Course ${code}`, courseType: "CORE", recommendedSemester: 5,
      lectureHours, tutorialHours, labHours, creditHours: lectureHours + tutorialHours + labHours,
    });
  };
  const cA = await course("CSEN501");
  const cB = await course("CSEN502");
  const cT = await course("CSEN503", { tutorialHours: 2 });
  const cM = await course("CSEN504", { lectureHours: 4 });
  const cX = await course("CSEN505");
  const offering = (c, groups) => CourseOffering.create({
    course: c._id, academicTerm: term._id, publicationStatus: "PUBLISHED", groups,
  });
  const offA = await offering(cA, [
    lecture(1, "MONDAY"), lecture(2, "TUESDAY", { assignedStudentCount: 9 }),
    lecture(3, "WEDNESDAY", { assignedStudentCount: 10 }), lecture(4, "THURSDAY"),
  ]);
  const offB = await offering(cB, [lecture(1, "THURSDAY", { room: "H5" })]);
  const offT = await offering(cT, [
    lecture(1, "SATURDAY", { room: "H3" }), lecture(2, "SATURDAY", { startTime: "10:00", endTime: "11:30", room: "H4" }),
    tutorial(1, 1, "SUNDAY"), tutorial(2, 1, "SUNDAY", { startTime: "11:45", endTime: "13:15", room: "c2.102" }),
    tutorial(3, 2, "SUNDAY", { startTime: "13:45", endTime: "15:15", room: "c2.103" }),
  ]);
  const late = { startTime: "13:45", endTime: "15:15", room: "H6" };
  const offM = await offering(cM, [
    lecture(1, "MONDAY", late), lecture(1, "WEDNESDAY", late),
    lecture(2, "TUESDAY", late), lecture(2, "THURSDAY", late),
  ]);
  const offX = await offering(cX, [lecture(1, "SATURDAY", { startTime: "15:45", endTime: "17:15" })]);

  let userNumber = 0;
  const user = (role, fullName) => {
    userNumber += 1;
    const domain = role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg";
    return User.create({
      username: `${role.toLowerCase()}${userNumber}`, fullName, email: `${role.toLowerCase()}${userNumber}@${domain}`,
      passwordHash: "not-used", role, accountStatus: "ACTIVE",
    });
  };
  const student = (u, studentId, studentType) => Student.create({
    user: u._id, studentId, studentType, major: "CS", gpa: 2, currentSemester: 5,
    academicStanding: "GOOD_ACADEMIC_STANDING", studyGroup: "1",
  });
  const [su1, su2, suNormal] = [await user("STUDENT", "Advising One"), await user("STUDENT", "Advising Two"), await user("STUDENT", "Normal Three")];
  const [au, au2, cu, adminUser] = [await user("ADVISOR", "Assigned Advisor"), await user("ADVISOR", "Other Advisor"),
    await user("COORDINATOR", "Main Coordinator"), await user("ADMINISTRATOR", "Main Admin")];
  const s1 = await student(su1, "61-00001", "ADVISING");
  const s2 = await student(su2, "61-00002", "ADVISING");
  await student(suNormal, "61-00003", "NORMAL");
  const advisor = await Advisor.create({ user: au._id, status: "ACTIVE" });
  await Advisor.create({ user: au2._id, status: "ACTIVE" });
  await AdvisorAssignment.create({ advisor: advisor._id, student: s1._id, status: "ACTIVE" });
  await AdvisorAssignment.create({ advisor: advisor._id, student: s2._id, status: "ACTIVE" });

  const entries = [
    { course: cA._id, courseOffering: offA._id, lectureGroupNumber: 1, creditHours: 4 },
    { course: cB._id, courseOffering: offB._id, lectureGroupNumber: 1, creditHours: 4 },
    { course: cT._id, courseOffering: offT._id, lectureGroupNumber: 1, tutorialGroupNumber: 1, creditHours: 4 },
    { course: cM._id, courseOffering: offM._id, lectureGroupNumber: 1, creditHours: 4 },
  ];
  const schedule = (s) => Schedule.create({
    student: s._id, academicTerm: term._id, scheduleType: "ADVISING", status: scheduleStatus,
    registeredCreditHours: 16, entries,
  });
  const sch1 = await schedule(s1);
  const sch2 = await schedule(s2);
  const viewer = (u) => ({ id: String(u._id), role: u.role });
  return {
    term, courses: { cA, cB, cT, cM, cX }, offerings: { offA, offB, offT, offM, offX },
    students: { s1, s2 }, schedules: { sch1, sch2 },
    viewers: {
      student1: viewer(su1), student2: viewer(su2), normal: viewer(suNormal), advisor: viewer(au),
      otherAdvisor: viewer(au2), coordinator: viewer(cu), admin: viewer(adminUser),
    },
  };
};

// Request body for "move my CSEN 501 lecture 1".
const lectureRequestBody = (f, extra = {}) => ({
  course: String(f.courses.cA._id), componentType: "LECTURE",
  currentSlot: { courseOffering: String(f.offerings.offA._id), groupNumber: 1, day: "MONDAY", startTime: "08:15", endTime: "09:45", room: "H1" },
  preferenceNote: "Prefer group 2 on Tuesday", ...extra,
});
const tutorialRequestBody = (f) => ({
  course: String(f.courses.cT._id), componentType: "TUTORIAL",
  currentSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 1, day: "SUNDAY", startTime: "10:00", endTime: "11:30", room: "c2.101" },
});
const multiRowRequestBody = (f) => ({
  course: String(f.courses.cM._id), componentType: "LECTURE",
  currentSlot: { courseOffering: String(f.offerings.offM._id), groupNumber: 1, day: "MONDAY", startTime: "13:45", endTime: "15:15", room: "H6" },
});

const counts = async (offeringId, type, groupNumber) => (await CourseOffering.findById(offeringId).lean()).groups
  .filter((group) => group.type === type && group.groupNumber === groupNumber)
  .map((group) => group.assignedStudentCount);

const createRunner = (title) => {
  let passed = 0;
  let failed = 0;
  const test = async (name, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`  ✓ ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`  ✗ ${name}\n      ${error.stack?.split("\n").slice(0, 3).join("\n      ")}`);
    }
  };
  const finish = () => {
    console.log(`\n${title}: ${passed} passed, ${failed} failed`);
    process.exitCode = failed ? 1 : 0;
  };
  return { test, finish };
};

module.exports = {
  startDb, stopDb, getDbUri, reconnectDb, buildApp, bearer, seed, counts, createRunner,
  lectureRequestBody, tutorialRequestBody, multiRowRequestBody,
  models: { AcademicTerm, Course, CourseOffering, User, Student, Advisor, AdvisorAssignment, Schedule, SlotChangeRequest },
  DAY,
};
