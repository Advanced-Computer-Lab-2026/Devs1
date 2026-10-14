require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");

const groupNumber = (offering, type) => {
  const group = offering.groups.find((item) => item.type === type);
  return group ? group.groupNumber : undefined;
};

const entryFor = (offering, options = {}) => ({
  course: offering.course,
  courseOffering: offering._id,
  lectureGroupNumber: groupNumber(offering, "LECTURE"),
  tutorialGroupNumber: groupNumber(offering, "TUTORIAL"),
  labGroupNumber: offering.course.labHours > 0 ? groupNumber(offering, "LAB") : undefined,
  creditHours: offering.course.creditHours,
  isMandatory: true,
  ...options,
});

const seedScheduleCalendarData = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const term = await getCurrentActiveAcademicTerm();
  if (!term) throw new Error("No academic term exists.");

  const coordinator = await User.findOne({ role: "COORDINATOR" }).lean();
  const students = await Student.find({ studentId: { $in: ["61-10005", "61-10001"] } })
    .populate("user", "fullName email")
    .lean();
  const studentsById = new Map(students.map((student) => [student.studentId, student]));

  const offerings = await CourseOffering.find({ academicTerm: term._id, publicationStatus: "PUBLISHED" })
    .populate("course", "code name creditHours")
    .lean();
  const offeringByCode = new Map(offerings.map((offering) => [offering.course.code.replace(/\s/g, ""), offering]));
  const getOffering = (code) => {
    const offering = offeringByCode.get(code.replace(/\s/g, ""));
    if (!offering) throw new Error(`No published ${code} offering exists for ${term.season} ${term.academicYear}.`);
    return offering;
  };

  const readyStudent = studentsById.get("61-10005");
  const draftStudent = studentsById.get("61-10001");
  if (!readyStudent || !draftStudent) throw new Error("Expected advising students were not found.");

  const readyOfferings = [getOffering("CSEN701"), getOffering("CSEN702"), getOffering("MATH 501")];
  const readyEntries = readyOfferings.map((offering) => entryFor(offering));
  await Schedule.findOneAndUpdate(
    { student: readyStudent._id, academicTerm: term._id },
    {
      $set: {
        scheduleType: "ADVISING",
        status: "READY_FOR_STUDENT_REVIEW",
        entries: readyEntries,
        registeredCreditHours: readyEntries.reduce((total, entry) => total + entry.creditHours, 0),
        readyForStudentReviewAt: new Date(),
        processedAt: null,
        lastUpdatedBy: coordinator?._id,
      },
      $setOnInsert: { version: 1 },
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

  const draftOffering = getOffering("CSEN701");
  const draftEntry = entryFor(draftOffering, { labGroupNumber: undefined });
  await Schedule.findOneAndUpdate(
    { student: draftStudent._id, academicTerm: term._id },
    {
      $set: {
        scheduleType: "ADVISING",
        status: "DRAFT",
        entries: [draftEntry],
        registeredCreditHours: draftEntry.creditHours,
        readyForStudentReviewAt: null,
        processedAt: null,
        lastUpdatedBy: coordinator?._id,
      },
      $setOnInsert: { version: 1 },
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

  console.log(`Schedule calendar data seeded for ${term.season} ${term.academicYear}.`);
  console.log(`READY_FOR_STUDENT_REVIEW: ${readyStudent.studentId} - ${readyStudent.user.fullName}`);
  console.log(`DRAFT: ${draftStudent.studentId} - ${draftStudent.user.fullName}`);
};

seedScheduleCalendarData()
  .catch((error) => {
    console.error("Schedule calendar data seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
