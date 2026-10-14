require("dotenv").config();

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const CourseOffering = require("../../src/models/CourseOffering");

const courseSet = (courses) =>
  courses.map((entry) => String(entry.course)).sort().join(",");

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });

  const term = await AcademicTerm.findOne({
    academicYear: "2026/2027",
    season: "WINTER",
  });
  if (!term) throw new Error("The active 2026/2027 WINTER academic term was not found.");

  const salma = await Student.findOne({ studentId: "62-20002" });
  if (!salma) throw new Error("Salma Normal (62-20002) was not found.");

  const salmaSchedule = await Schedule.findOne({
    student: salma._id,
    academicTerm: term._id,
    scheduleType: "STANDARD",
    status: "PROCESSED",
  }).populate("standardScheduleTemplate");
  if (!salmaSchedule?.standardScheduleTemplate) {
    throw new Error("Salma does not have a processed standard schedule in the active term.");
  }

  const sourceTemplate = salmaSchedule.standardScheduleTemplate;
  const candidates = await StandardScheduleTemplate.find({
    academicTerm: term._id,
    major: sourceTemplate.major,
    semester: sourceTemplate.semester,
    publicationStatus: "PUBLISHED",
    groupNumber: { $ne: sourceTemplate.groupNumber },
  });

  const targetTemplate = candidates.find((template) =>
    courseSet(template.courses) === courseSet(sourceTemplate.courses) &&
    template.courses.some((entry) =>
      entry.tutorialGroupNumber !== sourceTemplate.courses.find(
        (sourceEntry) => String(sourceEntry.course) === String(entry.course)
      )?.tutorialGroupNumber
    )
  );
  if (!targetTemplate) {
    throw new Error("No published matching template with a different tutorial group was found.");
  }

  const password = "Test1234!";
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.findOneAndUpdate(
    { email: "ziad.normal@student.guc.edu.eg" },
    {
      $set: {
        username: "ziad.normal",
        fullName: "Ziad Normal",
        passwordHash,
        role: "STUDENT",
        accountStatus: "ACTIVE",
      },
    },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );

  const ziad = await Student.findOneAndUpdate(
    { user: user._id },
    {
      $set: {
        studentId: "62-20003",
        studentType: "NORMAL",
        faculty: "MET",
        major: sourceTemplate.major,
        gpa: 2.5,
        currentSemester: sourceTemplate.semester,
        academicStanding: "GOOD_ACADEMIC_STANDING",
        enrollmentStatus: "ACTIVE",
        walletBalance: 0,
        studyGroup: String(targetTemplate.groupNumber),
      },
    },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );

  const existingSchedule = await Schedule.findOne({ student: ziad._id, academicTerm: term._id });
  const entries = targetTemplate.courses.map((entry) => ({
    course: entry.course,
    courseOffering: entry.courseOffering,
    lectureGroupNumber: entry.lectureGroupNumber,
    tutorialGroupNumber: entry.tutorialGroupNumber,
    labGroupNumber: entry.labGroupNumber,
    creditHours: entry.creditHours,
    isMandatory: true,
    addedThroughExtraHours: false,
  }));

  await Schedule.findOneAndUpdate(
    { student: ziad._id, academicTerm: term._id },
    {
      $set: {
        scheduleType: "STANDARD",
        status: "PROCESSED",
        standardScheduleTemplate: targetTemplate._id,
        entries,
        registeredCreditHours: targetTemplate.registeredCreditHours,
        processedAt: new Date(),
      },
      $setOnInsert: { version: 1 },
    },
    { returnDocument: "after", upsert: true, runValidators: true }
  );

  if (!existingSchedule) {
    for (const entry of entries) {
      const offering = await CourseOffering.findById(entry.courseOffering);
      if (!offering) continue;
      for (const group of offering.groups) {
        const selected =
          (group.type === "LECTURE" && Number(group.groupNumber) === Number(entry.lectureGroupNumber)) ||
          (group.type === "TUTORIAL" && Number(group.groupNumber) === Number(entry.tutorialGroupNumber)) ||
          (group.type === "LAB" && Number(group.groupNumber) === Number(entry.labGroupNumber));
        if (selected) group.assignedStudentCount = Number(group.assignedStudentCount || 0) + 1;
      }
      await offering.save();
    }
  }

  console.log(JSON.stringify({
    student: {
      name: user.fullName,
      email: user.email,
      username: user.username,
      studentId: ziad.studentId,
      password,
    },
    academicTerm: `${term.academicYear} ${term.season}`,
    source: {
      studentId: salma.studentId,
      groupNumber: sourceTemplate.groupNumber,
      courses: sourceTemplate.courses.map((entry) => ({
        course: String(entry.course),
        lecture: entry.lectureGroupNumber,
        tutorial: entry.tutorialGroupNumber,
        lab: entry.labGroupNumber,
      })),
    },
    target: {
      groupNumber: targetTemplate.groupNumber,
      templateId: String(targetTemplate._id),
      courses: entries.map((entry) => ({
        course: String(entry.course),
        lecture: entry.lectureGroupNumber,
        tutorial: entry.tutorialGroupNumber,
        lab: entry.labGroupNumber,
      })),
    },
  }, null, 2));
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
