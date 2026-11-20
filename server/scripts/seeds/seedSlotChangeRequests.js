// Create one genuine pending request from an existing review-ready schedule.
// Example: node scripts/seeds/seedSlotChangeRequests.js --student-id=61-00001
//   --course-code=CSEN501 --component=LECTURE --note="Prefer Tuesday" --apply
// Without --apply this validates the source records and only prints a preview.
require("dotenv").config();
const mongoose = require("mongoose");
const Student = require("../../src/models/Student");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const { mapOfferingGroup } = require("../../src/services/courseOfferingService");
const { verifyAdvisingDeadline } = require("../../src/services/deadlineService");
const { createSlotChangeRequest } = require("../../src/services/slotChangeService");

const fieldFor = { LECTURE: "lectureGroupNumber", TUTORIAL: "tutorialGroupNumber", LAB: "labGroupNumber" };
const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const studentId = option("student-id");
  const courseCode = option("course-code");
  const componentType = option("component")?.toUpperCase();
  const preferenceNote = option("note") || "";
  const apply = process.argv.includes("--apply");
  if (!/^\d{2}-\d{5}$/.test(studentId || "") || !courseCode || !fieldFor[componentType] || preferenceNote.length > 1000) {
    throw new Error("Provide --student-id=XX-XXXXX, --course-code=CODE, --component=LECTURE|TUTORIAL|LAB and an optional note up to 1000 characters.");
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  try {
    const term = await verifyAdvisingDeadline();
    const student = await Student.findOne({ studentId, studentType: "ADVISING" }).lean();
    const course = await Course.findOne({ code: courseCode }).lean();
    if (!student || !course) throw new Error("The advising student or course does not exist.");
    const schedule = await Schedule.findOne({ student: student._id, academicTerm: term._id,
      scheduleType: "ADVISING", status: "READY_FOR_STUDENT_REVIEW" }).lean();
    const entry = schedule?.entries.find((item) => String(item.course) === String(course._id));
    const field = fieldFor[componentType];
    if (!entry || entry[field] == null) throw new Error("The review-ready schedule does not contain the selected assigned component.");
    const offering = await CourseOffering.findById(entry.courseOffering).lean();
    if (!offering || offering.publicationStatus !== "PUBLISHED" ||
        String(offering.academicTerm) !== String(term._id) || String(offering.course) !== String(course._id)) {
      throw new Error("The scheduled course offering is not a published offering for this term.");
    }
    const current = (offering.groups || []).filter(Boolean)
      .map((row) => mapOfferingGroup(row, offering.groups, offering.eligibleGroups))
      .find((row) => row.type === componentType && row.groupNumber === entry[field] &&
        (!row.major || row.major === student.major));
    if (!current) throw new Error("The assigned slot is missing from the offering.");
    const body = { course: String(course._id), componentType,
      currentSlot: { courseOffering: String(offering._id), groupNumber: current.groupNumber,
        day: current.day, startTime: current.startTime, endTime: current.endTime, room: current.room },
      ...(preferenceNote ? { preferenceNote } : {}) };
    if (!apply) {
      console.log(JSON.stringify({ mode: "dry-run", eligible: true, componentType, currentGroup: current.groupNumber }));
      return;
    }
    const result = await createSlotChangeRequest({ id: String(student.user), role: "STUDENT" }, body);
    console.log(JSON.stringify({ mode: "applied", status: result.request.status }));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(`Slot-change seed failed: ${error.name}: ${error.message}`);
  process.exitCode = 1;
});
