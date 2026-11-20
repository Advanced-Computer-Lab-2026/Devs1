// Read-only audit of persisted slot-change requests. Prints counts, never IDs or
// student details, so it is safe to run before choosing a repair strategy.
require("dotenv").config();
const mongoose = require("mongoose");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const CourseOffering = require("../../src/models/CourseOffering");
const Course = require("../../src/models/Course");
const Notification = require("../../src/models/Notification");
const { mapOfferingGroup } = require("../../src/services/courseOfferingService");

const fieldFor = { LECTURE: "lectureGroupNumber", TUTORIAL: "tutorialGroupNumber", LAB: "labGroupNumber" };
const key = (value) => String(value || "");
const matchesSlot = (slot, offering, major, type) => Boolean(slot && offering && (offering.groups || [])
  .filter(Boolean)
  .map((row) => mapOfferingGroup(row, offering.groups, offering.eligibleGroups))
  .some((row) => row.type === type && row.groupNumber === slot.groupNumber &&
    (!row.major || row.major === major) && row.day === slot.day &&
    row.startTime === slot.startTime && row.endTime === slot.endTime && row.room === slot.room));

async function main() {
  const auditAllOfferings = process.argv.includes("--all-offerings");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  try {
    const requests = await SlotChangeRequest.find().lean();
    const ids = (values) => [...new Set(values.map(key).filter(Boolean))];
    const [students, schedules, offerings, courses] = await Promise.all([
      Student.find({ _id: { $in: ids(requests.map((r) => r.student)) } }).lean(),
      Schedule.find({ _id: { $in: ids(requests.map((r) => r.schedule)) } }).lean(),
      CourseOffering.find({ _id: { $in: ids(requests.flatMap((r) =>
        [r.currentSlot?.courseOffering, r.requestedReplacementSlot?.courseOffering])) } }).lean(),
      Course.find({ _id: { $in: ids(requests.map((r) => r.course)) } }).lean(),
    ]);
    const index = (items) => new Map(items.map((item) => [key(item._id), item]));
    const byStudent = index(students), bySchedule = index(schedules), byOffering = index(offerings), byCourse = index(courses);
    const counts = {
      total: requests.length, byStatus: {}, missingReference: 0, wrongStudentOrSchedule: 0,
      invalidCurrentSlot: 0, invalidApprovedSlot: 0, stalePendingAssignment: 0,
      legacyPairingResponse: 0, legacyPairingNotification: 0, invalidRequestSchema: 0,
      mismatchedOfferingSeatRows: 0, seatCountDifferences: [], auditedOfferings: 0,
      auditedSchedules: 0, invalidOfferingSchema: 0, invalidScheduleSchema: 0,
    };
    for (const request of requests) {
      try { await new SlotChangeRequest(request).validate(); }
      catch { counts.invalidRequestSchema += 1; }
      counts.byStatus[request.status] = (counts.byStatus[request.status] || 0) + 1;
      const student = byStudent.get(key(request.student));
      const schedule = bySchedule.get(key(request.schedule));
      const offering = byOffering.get(key(request.currentSlot?.courseOffering));
      const course = byCourse.get(key(request.course));
      if (!student || !schedule || !offering || !course) counts.missingReference += 1;
      if (student?.studentType !== "ADVISING" || key(schedule?.student) !== key(student?._id) ||
          schedule?.scheduleType !== "ADVISING" || key(schedule?.academicTerm) !== key(offering?.academicTerm) ||
          key(offering?.course) !== key(course?._id)) counts.wrongStudentOrSchedule += 1;
      try {
        if (!matchesSlot(request.currentSlot, offering, student?.major, request.componentType)) counts.invalidCurrentSlot += 1;
        if (request.status === "APPROVED" && !matchesSlot(request.requestedReplacementSlot,
          byOffering.get(key(request.requestedReplacementSlot?.courseOffering)), student?.major, request.componentType)) {
          counts.invalidApprovedSlot += 1;
        }
      } catch {
        counts.invalidCurrentSlot += 1;
      }
      if (request.status === "PENDING") {
        const entry = schedule?.entries?.find((item) => key(item.course) === key(request.course));
        const field = fieldFor[request.componentType];
        if (schedule?.status !== "READY_FOR_STUDENT_REVIEW" || !entry || !field ||
            entry[field] !== request.currentSlot?.groupNumber ||
            key(entry.courseOffering) !== key(request.currentSlot?.courseOffering)) counts.stalePendingAssignment += 1;
      }
      if (/different lecture group|groups must (stay )?paired/i.test(request.responseNote || "")) {
        counts.legacyPairingResponse += 1;
      }
    }
    counts.legacyPairingNotification = await Notification.countDocuments({
      type: { $regex: /SLOT_CHANGE/ },
      message: { $regex: /different (lecture )?group|groups must (stay )?paired/i },
    });
    const seatOfferings = auditAllOfferings ? await CourseOffering.find().lean() : offerings;
    counts.auditedOfferings = seatOfferings.length;
    const referencedOfferingIds = seatOfferings.map((offering) => offering._id);
    const relatedSchedules = referencedOfferingIds.length
      ? await Schedule.find({ "entries.courseOffering": { $in: referencedOfferingIds } }).lean() : [];
    counts.auditedSchedules = relatedSchedules.length;
    for (const offering of seatOfferings) {
      try { await new CourseOffering(offering).validate(); }
      catch { counts.invalidOfferingSchema += 1; }
    }
    for (const schedule of relatedSchedules) {
      try { await new Schedule(schedule).validate(); }
      catch { counts.invalidScheduleSchema += 1; }
    }
    const relatedStudents = await Student.find({ _id: { $in: ids(relatedSchedules.map((schedule) => schedule.student)) } })
      .select("major").lean();
    const majorByStudent = new Map(relatedStudents.map((student) => [key(student._id), student.major]));
    for (const offering of seatOfferings) {
      for (const row of offering.groups || []) {
        if (!row) continue;
        const mapped = mapOfferingGroup(row, offering.groups, offering.eligibleGroups);
        const field = fieldFor[row.type];
        const assigned = relatedSchedules.reduce((total, schedule) => total +
          schedule.entries.filter((entry) => key(entry.courseOffering) === key(offering._id) &&
            entry[field] === row.groupNumber && (!mapped.major || mapped.major === majorByStudent.get(key(schedule.student)))).length, 0);
        if (assigned !== row.assignedStudentCount) {
          counts.mismatchedOfferingSeatRows += 1;
          if (counts.seatCountDifferences.length < 10) {
            counts.seatCountDifferences.push({ component: row.type, stored: row.assignedStudentCount, scheduled: assigned });
          }
        }
      }
    }
    console.log(JSON.stringify(counts, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(`Slot-change audit failed: ${error.name}: ${error.message}`);
  process.exitCode = 1;
});
