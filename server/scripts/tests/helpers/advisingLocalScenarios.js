// Test scenarios for the local advising environment (serveAdvisingLocal.js).
// Requirements 40, 46, 48, 59, 60, 63-68, 81, 82, 121-123.
//
// The project seeds give a working base, but some cases cannot be reached with
// them alone. This module adds exactly those cases. It runs only against the
// local in-memory database: the caller checks the connection first. Every step
// is safe to rerun, and documents are written through Mongoose models so the
// schema validation applies.
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const AcademicRecord = require("../../../src/models/AcademicRecord");
const BachelorOffering = require("../../../src/models/BachelorOffering");
const BachelorProject = require("../../../src/models/BachelorProject");
const Course = require("../../../src/models/Course");
const CourseOffering = require("../../../src/models/CourseOffering");
const Installment = require("../../../src/models/Installment");
const Schedule = require("../../../src/models/Schedule");
const Student = require("../../../src/models/Student");

const DAY = 24 * 60 * 60 * 1000;

const findStudent = async (studentId) => {
  const student = await Student.findOne({ studentId });
  assert.ok(student, `Seeded student ${studentId} is missing; run the project seeds first.`);
  return student;
};

const findCourse = async (code) => {
  const course = await Course.findOne({ code });
  assert.ok(course, `Seeded course ${code} is missing; run seedCourses.js first.`);
  return course;
};

// Requirements 59, 60 and 63: the calendar seed marks every draft course as
// mandatory, so the Advisor could never remove one. Student 61-10001's draft
// courses are made optional so they can be removed to make room for the
// bachelor project taken this term.
const makeDraftCoursesOptional = async (studentId) => {
  const student = await findStudent(studentId);
  const schedules = await Schedule.find({ student: student._id });
  for (const schedule of schedules) {
    for (const entry of schedule.entries || []) entry.isMandatory = false;
    await schedule.save();
  }
  return `${studentId}: ${schedules.length} schedule(s) with optional courses`;
};

// Requirement 60: the transcript seed marks the student's semester-7 courses as
// in progress (CURRENT) in the same term the draft is for, and courses in
// progress cannot be requested as extra hours. Clearing them leaves 61-10001
// not yet registered this term, so the core courses can be taken with the
// bachelor project through the extra-hours flow.
const clearCurrentRegistrations = async (studentId, term) => {
  const student = await findStudent(studentId);
  const result = await AcademicRecord.deleteMany({ student: student._id, academicTerm: term._id, status: "CURRENT" });
  return `${studentId}: ${result.deletedCount} in-progress record(s) for this term cleared`;
};

// Requirements 63 and 64: a failed mandatory course that is offered this term.
const failCourse = async (studentId, code) => {
  const student = await findStudent(studentId);
  const course = await findCourse(code);
  const record = await AcademicRecord.findOne({ student: student._id, course: course._id });
  assert.ok(record, `${studentId} has no academic record for ${code}.`);
  record.status = "FAILED";
  record.grade = "F";
  await record.save();
  return `${studentId}: ${code} failed (F)`;
};

// Requirements 40 and 48: a second CS tutorial group of MATH 501 in the same
// lecture group, so a slot-change request has a free group to move to.
const addTutorialGroup = async (code, term) => {
  const course = await findCourse(code);
  const offering = await CourseOffering.findOne({ course: course._id, academicTerm: term._id });
  assert.ok(offering, `${code} has no offering in the current term.`);
  const groupNumber = 3;
  if (offering.groups.some((group) => group.major === "CS" && group.type === "TUTORIAL" && group.groupNumber === groupNumber)) {
    return `${code}: CS tutorial group ${groupNumber} already present`;
  }
  const source = offering.groups.find((group) => group.major === "CS" && group.type === "TUTORIAL" && group.groupNumber === 1);
  assert.ok(source, `${code} has no CS tutorial group 1 to copy.`);
  const { _id, ...rest } = source.toObject();
  offering.groups.push({ ...rest, groupNumber, day: "THURSDAY", startTime: "15:45", endTime: "17:15", room: "c7.310" });
  await offering.save();
  return `${code}: CS tutorial group ${groupNumber} added (Thursday 15:45, c7.310)`;
};

// Requirements 40, 81 and 82: a completed schedule waiting for the student's review.
const setScheduleStatus = async (studentId, term, status) => {
  const student = await findStudent(studentId);
  const schedule = await Schedule.findOne({ student: student._id, academicTerm: term._id });
  assert.ok(schedule, `${studentId} has no schedule in the current term.`);
  schedule.status = status;
  await schedule.save();
  return `${studentId}: schedule ${status}`;
};

// Requirement 60: a published bachelor offering (project + weekly meeting) in
// the current term, so the Advisor can put the project into the draft.
const publishBachelorOffering = async (projectCode, term) => {
  const project = await BachelorProject.findOne({ code: projectCode });
  assert.ok(project, `Bachelor project ${projectCode} is missing; run seedBachelorProjects.js first.`);
  let offering = await BachelorOffering.findOne({ bachelorProject: project._id, academicTerm: term._id });
  if (!offering) {
    offering = new BachelorOffering({
      bachelorProject: project._id,
      academicTerm: term._id,
      meetings: [{ day: "SUNDAY", startTime: "08:15", endTime: "09:45", location: "C7.201" }],
      publicationStatus: "PUBLISHED",
    });
    await offering.save();
  }
  return `${projectCode}: offering ${offering.publicationStatus} for ${term.season} ${term.academicYear}`;
};

// Requirement 60: companion courses follow the extra-hours payment flow. The
// wallet path needs enough balance; the next-installment path needs an
// upcoming installment.
const preparePayment = async (studentId, term, walletBalance) => {
  const student = await findStudent(studentId);
  if ((student.walletBalance || 0) < walletBalance) {
    student.walletBalance = walletBalance;
    await student.save();
  }
  const reference = `LOCAL-INST-${studentId}`;
  let installment = await Installment.findOne({ reference });
  if (!installment) {
    installment = new Installment({
      student: student._id,
      academicTerm: term._id,
      reference,
      dueDate: new Date(Date.now() + 30 * DAY),
      baseAmount: 50000,
      totalAmount: 50000,
    });
    await installment.save();
  }
  return `${studentId}: wallet EGP ${student.walletBalance}, installment ${reference} due ${installment.dueDate.toISOString().slice(0, 10)}`;
};

const applyAdvisingScenarios = async (term) => {
  const { host, port, name } = mongoose.connection;
  assert.ok(host === "127.0.0.1" && Number(port) === 27999 && name === "devs1local",
    "Scenarios only run against the local in-memory database (127.0.0.1:27999/devs1local).");
  return [
    await makeDraftCoursesOptional("61-10001"),
    await clearCurrentRegistrations("61-10001", term),
    await failCourse("61-10010", "CSEN 301"),
    await addTutorialGroup("MATH 501", term),
    await setScheduleStatus("61-10005", term, "READY_FOR_STUDENT_REVIEW"),
    await publishBachelorOffering("BP-001", term),
    await preparePayment("61-10001", term, 20000),
  ];
};

module.exports = { applyAdvisingScenarios };
