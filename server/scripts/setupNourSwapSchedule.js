require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../src/models/User");
const Student = require("../src/models/Student");
const Schedule = require("../src/models/Schedule");
const AcademicTerm = require("../src/models/AcademicTerm");
const Course = require("../src/models/Course");
const CourseOffering = require("../src/models/CourseOffering");
const StandardScheduleTemplate = require("../src/models/StandardScheduleTemplate");

const NOUR_EMAIL = "nour.normal@student.guc.edu.eg";
const TEMPLATE_KEY = "swap-demo:2026-2027-winter:dmet:semester-5:csen-501:lecture-1:tutorial-1:lab-1";

async function setup() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const session = await mongoose.startSession();
  let summary;

  try {
    await session.withTransaction(async () => {
      const [term, user, course] = await Promise.all([
        AcademicTerm.findOne({ academicYear: "2026/2027", season: "WINTER" }).session(session),
        User.findOne({ email: NOUR_EMAIL }).session(session),
        Course.findOne({ code: "CSEN 501" }).session(session),
      ]);
      if (!term || !user || !course) throw new Error("Nour, the active test term, or CSEN 501 is missing.");

      const student = await Student.findOne({ user: user._id }).session(session);
      if (!student || student.studentType !== "NORMAL") throw new Error("Nour must be an existing normal student.");
      const existingSchedule = await Schedule.findOne({ student: student._id, academicTerm: term._id }).session(session);
      if (existingSchedule) throw new Error("Nour already has a schedule in this term; setup stopped without replacing it.");

      const offering = await CourseOffering.findOne({ course: course._id, academicTerm: term._id }).session(session);
      if (!offering || offering.publicationStatus !== "PUBLISHED") throw new Error("The published CSEN 501 offering is missing.");

      const selectedGroups = [
        { type: "LECTURE", groupNumber: 1 },
        { type: "TUTORIAL", groupNumber: 1 },
        { type: "LAB", groupNumber: 1 },
      ];
      for (const group of selectedGroups) {
        const existing = offering.groups.find((candidate) =>
          candidate.type === group.type && Number(candidate.groupNumber) === group.groupNumber && candidate.major === "DMET"
        );
        if (!existing) throw new Error(`${group.type} group ${group.groupNumber} is missing.`);
        if (existing.assignedStudentCount >= existing.maximumCapacity) throw new Error(`${group.type} group ${group.groupNumber} is full.`);
        existing.assignedStudentCount += 1;
      }
      await offering.save({ session, validateBeforeSave: true });

      const template = await StandardScheduleTemplate.create([{
        academicTerm: term._id,
        major: "DMET",
        semester: 5,
        studyGroup: "1",
        groupNumber: 1,
        name: "DMET Semester 5 - CSEN 501 Lecture 1 Tutorial 1",
        courses: [{
          course: course._id,
          courseOffering: offering._id,
          lectureGroupNumber: 1,
          tutorialGroupNumber: 1,
          labGroupNumber: 1,
          creditHours: course.creditHours,
        }],
        registeredCreditHours: course.creditHours,
        publicationStatus: "PUBLISHED",
        templateIdentityKey: TEMPLATE_KEY,
      }], { session }).then(([created]) => created);

      student.major = "DMET";
      student.currentSemester = 5;
      student.studyGroup = "1";
      await student.save({ session, validateBeforeSave: true });

      const schedule = await Schedule.create([{
        student: student._id,
        academicTerm: term._id,
        scheduleType: "STANDARD",
        status: "PROCESSED",
        standardScheduleTemplate: template._id,
        entries: [{
          course: course._id,
          courseOffering: offering._id,
          lectureGroupNumber: 1,
          tutorialGroupNumber: 1,
          labGroupNumber: 1,
          creditHours: course.creditHours,
          isMandatory: true,
          addedThroughExtraHours: false,
        }],
        registeredCreditHours: course.creditHours,
        processedAt: new Date(),
        lastUpdatedBy: user._id,
      }], { session }).then(([created]) => created);

      summary = {
        account: { name: user.fullName, email: user.email, username: user.username, studentId: student.studentId },
        scheduleId: String(schedule._id),
        templateId: String(template._id),
        group: 1,
        course: `${course.code} - ${course.name}`,
        components: { lecture: 1, tutorial: 1, lab: 1 },
      };
    });
  } finally {
    await session.endSession();
  }

  console.log(JSON.stringify(summary, null, 2));
}

setup()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
