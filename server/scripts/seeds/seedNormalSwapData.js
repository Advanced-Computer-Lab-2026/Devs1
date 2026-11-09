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
const WholeScheduleSwapRequest = require("../../src/models/WholeScheduleSwapRequest");

const courseSet = (courses) =>
  courses.map((entry) => String(entry.course)).sort().join(",");
const lectureGroupNumber = (template) => {
  const numbers = [...new Set(template.courses.map((entry) => Number(entry.lectureGroupNumber)))];
  return numbers.length === 1 ? numbers[0] : null;
};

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
  });

  const targetTemplate = candidates.find((template) =>
    String(template._id) !== String(sourceTemplate._id) &&
    courseSet(template.courses) === courseSet(sourceTemplate.courses) &&
    lectureGroupNumber(template) !== null &&
    lectureGroupNumber(template) !== lectureGroupNumber(sourceTemplate) &&
    template.courses.some((entry) => {
      const sourceEntry = sourceTemplate.courses.find(
        (candidate) => String(candidate.course) === String(entry.course)
      );
      return (
        Number(entry.lectureGroupNumber) !== Number(sourceEntry?.lectureGroupNumber) ||
        Number(entry.tutorialGroupNumber || 0) !== Number(sourceEntry?.tutorialGroupNumber || 0)
      );
    })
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
        studyGroup: String(lectureGroupNumber(targetTemplate)),
      },
    },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );

  const existingSchedule = await Schedule.findOne({ student: ziad._id, academicTerm: term._id }).lean();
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

  const assignmentCount = (scheduleEntries, offeringId, type, groupNumber) =>
    (scheduleEntries || []).filter((entry) =>
      String(entry.courseOffering) === String(offeringId) &&
      Number(entry[`${type.toLowerCase()}GroupNumber`]) === Number(groupNumber)
    ).length;
  const offeringIds = [...new Set([
    ...(existingSchedule?.entries || []).map((entry) => String(entry.courseOffering)),
    ...entries.map((entry) => String(entry.courseOffering)),
  ])];
  for (const offeringId of offeringIds) {
    const offering = await CourseOffering.findById(offeringId);
    if (!offering) continue;
    for (const group of offering.groups) {
      const before = assignmentCount(existingSchedule?.entries, offeringId, group.type, group.groupNumber);
      const after = assignmentCount(entries, offeringId, group.type, group.groupNumber);
      const delta = after - before;
      if (delta) {
        group.assignedStudentCount = Math.max(0, Number(group.assignedStudentCount || 0) + delta);
      }
    }
    await offering.save();
  }

  const [savedSalmaSchedule, savedZiadSchedule, ziadOpenRequest] = await Promise.all([
    Schedule.findOne({ student: salma._id, academicTerm: term._id }).lean(),
    Schedule.findOne({ student: ziad._id, academicTerm: term._id }).lean(),
    WholeScheduleSwapRequest.findOne({ requester: ziad._id, status: "OPEN" }).lean(),
  ]);
  if (
    savedSalmaSchedule?.status !== "PROCESSED" ||
    savedZiadSchedule?.status !== "PROCESSED" ||
    courseSet(savedSalmaSchedule?.entries || []) !== courseSet(savedZiadSchedule?.entries || []) ||
    lectureGroupNumber(sourceTemplate) === lectureGroupNumber(targetTemplate)
  ) {
    throw new Error("Salma and Ziad were not saved as processed, exact-course, different-group swap partners.");
  }
  if (ziadOpenRequest) {
    throw new Error("Ziad already has an open swap request. Withdraw or complete it before reseeding this demo pair.");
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
