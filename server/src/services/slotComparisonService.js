const SlotChangeRequest = require("../models/SlotChangeRequest");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const BachelorOffering = require("../models/BachelorOffering");
const {
  SlotChangeError,
  COMPONENT_FIELDS,
  assertAdvisorAssignedToStudent,
} = require("./slotChangeService");
const { mapOfferingGroup } = require("./courseOfferingService");
const { timeToMinutes, overlaps } = require("../utils/timetable");

const fail = (message, status = 409) => { throw new SlotChangeError(message, status); };
const withSession = (query, session) => (session ? query.session(session) : query);
const mapGroups = (offering, major) => (offering.groups || [])
  .map((group) => mapOfferingGroup(group, offering.groups, offering.eligibleGroups))
  .filter((group) => !group.major || group.major === major);
const meetingsOverlap = (left, right) => left.day === right.day && overlaps(
  { start: timeToMinutes(left.startTime), end: timeToMinutes(left.endTime) },
  { start: timeToMinutes(right.startTime), end: timeToMinutes(right.endTime) }
);

// Loads everything needed to judge a request's alternatives. Pass a session to
// read inside a transaction (Requirement 48 approvals).
const loadSlotRequestContext = async (request, session = null) => {
  const student = await withSession(
    Student.findById(request.student).populate("user", "fullName"), session
  ).lean();
  if (!student) fail("Student not found.", 404);
  const schedule = await withSession(Schedule.findById(request.schedule), session).lean();
  if (!schedule || String(schedule.student) !== String(student._id)) {
    fail("The request's schedule is missing or no longer belongs to this student.");
  }
  const offerings = await withSession(CourseOffering.find({
    _id: { $in: schedule.entries.map((item) => item.courseOffering) },
  }).populate("course", "code name lectureHours tutorialHours labHours"), session).lean();
  const bachelor = schedule.bachelorProject?.offering
    ? await withSession(BachelorOffering.findById(schedule.bachelorProject.offering), session).lean()
    : null;
  return { request, student, schedule, offerings, bachelor };
};

// Groups the requested component's rows by group number (all rows of a group
// move together) and returns `describe`, which reports seats, clashes with the
// rest of the timetable and pairing restrictions for one group.
const analyzeSlotRequest = ({ request, student, schedule, offerings, bachelor }) => {
  const entry = schedule.entries.find((item) => String(item.course) === String(request.course));
  const field = COMPONENT_FIELDS[request.componentType];
  if (!entry || !field || entry[field] == null) {
    fail("The requested component is no longer in the student's schedule.");
  }
  const byId = new Map(offerings.map((offering) => [String(offering._id), offering]));
  const timetable = [];
  for (const item of schedule.entries) {
    const offering = byId.get(String(item.courseOffering));
    if (!offering?.course || String(offering.course._id) !== String(item.course) ||
        String(offering.academicTerm) !== String(schedule.academicTerm)) {
      fail("A scheduled course offering is missing or inconsistent. Repair the schedule before comparing slots.");
    }
    const groups = mapGroups(offering, student.major);
    for (const [type, selectedField] of Object.entries(COMPONENT_FIELDS)) {
      if (item[selectedField] == null) continue;
      const rows = groups.filter((group) => group.type === type && group.groupNumber === item[selectedField]);
      if (!rows.length) fail("A selected group no longer exists. Repair the schedule before comparing slots.");
      if (item === entry && type === request.componentType) continue;
      timetable.push(...rows.map((row) => ({ ...row, courseCode: offering.course.code })));
    }
  }
  if (schedule.bachelorProject?.offering) {
    if (!bachelor || String(bachelor.academicTerm) !== String(schedule.academicTerm)) {
      fail("The bachelor offering is missing or belongs to another term.");
    }
    timetable.push(...bachelor.meetings.map((meeting) => ({ ...meeting, courseCode: "Bachelor project", type: "MEETING" })));
  }
  const offering = byId.get(String(entry.courseOffering));
  const groups = mapGroups(offering, student.major);
  const componentGroups = groups.filter((group) => group.type === request.componentType);
  const buckets = new Map();
  for (const group of componentGroups) {
    if (!buckets.has(group.groupNumber)) buckets.set(group.groupNumber, []);
    buckets.get(group.groupNumber).push(group);
  }
  const describe = (groupNumber, slots) => {
    const restrictions = [];
    if (offering.publicationStatus !== "PUBLISHED") restrictions.push("The offering is not published.");
    const expectedRows = Math.ceil(Number(offering.course[`${request.componentType.toLowerCase()}Hours`] || 0) / 2);
    if (slots.length < expectedRows) restrictions.push("The group does not contain all required meetings.");
    if (request.componentType === "TUTORIAL" && slots.some((slot) => slot.lectureGroupNumber !== entry.lectureGroupNumber)) {
      restrictions.push("This tutorial belongs to a different lecture group.");
    }
    if (request.componentType === "LECTURE" && groups.some((slot) => slot.type === "TUTORIAL" &&
        slot.groupNumber === entry.tutorialGroupNumber && slot.lectureGroupNumber !== groupNumber)) {
      restrictions.push("The selected tutorial belongs to a different lecture group.");
    }
    if ((request.componentType === "TUTORIAL" && entry.labGroupNumber != null && groupNumber !== entry.labGroupNumber) ||
        (request.componentType === "LAB" && groupNumber !== (entry.tutorialGroupNumber ?? Number(student.studyGroup)))) {
      restrictions.push("Tutorial and lab groups must stay paired; related components would also need to change.");
    }
    const clashes = [];
    slots.forEach((slot, index) => {
      for (const other of [...timetable, ...slots.slice(index + 1)]) {
        if (meetingsOverlap(slot, other)) clashes.push({
          slotId: slot.id, day: slot.day, startTime: other.startTime, endTime: other.endTime,
          courseCode: other.courseCode || offering.course.code, componentType: other.type,
          groupNumber: other.groupNumber ?? null,
        });
      }
    });
    const remainingSeats = Math.min(...slots.map((slot) => slot.remainingCapacity));
    return {
      groupNumber, slots, remainingSeats, clashes, restrictions,
      available: remainingSeats > 0 && !clashes.length && !restrictions.length,
      isRequested: String(request.requestedReplacementSlot?.courseOffering) === String(offering._id) &&
        request.requestedReplacementSlot?.groupNumber === groupNumber,
    };
  };
  return { entry, field, offering, currentNumber: entry[field], buckets, describe };
};

// Comparison only: all rows of a logical group move together; no seats are reserved.
const compareSlotChangeRequest = async (viewer, requestId) => {
  if (!viewer || !["ADVISOR", "COORDINATOR"].includes(viewer.role) || !(viewer.id || viewer._id)) {
    fail("Only advisors and coordinators can compare slots.", 403);
  }
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    fail("Must be a valid 24 character identifier.", 400);
  }
  const request = await SlotChangeRequest.findById(requestId).lean();
  if (!request) fail("Slot-change request not found.", 404);
  await assertAdvisorAssignedToStudent(viewer, request.student);
  const context = await loadSlotRequestContext(request);
  const { offering, currentNumber, buckets, describe } = analyzeSlotRequest(context);
  const { student, schedule } = context;
  const current = describe(currentNumber, buckets.get(currentNumber));
  const snapshot = request.currentSlot;
  const snapshotChanged = String(snapshot.courseOffering) !== String(offering._id) ||
    snapshot.groupNumber !== currentNumber || !current.slots.some((slot) =>
      slot.day === snapshot.day && slot.startTime === snapshot.startTime &&
      slot.endTime === snapshot.endTime && slot.room === snapshot.room);
  return {
    requestId: String(request._id), scheduleVersion: schedule.version,
    student: { studentId: student.studentId, fullName: student.user?.fullName || "Unknown Student" },
    course: { code: offering.course.code, name: offering.course.name },
    componentType: request.componentType, current, submittedSlot: snapshot, snapshotChanged,
    alternatives: [...buckets.entries()].filter(([number]) => number !== currentNumber)
      .sort(([left], [right]) => left - right).map(([number, slots]) => describe(number, slots)),
  };
};

module.exports = { compareSlotChangeRequest, loadSlotRequestContext, analyzeSlotRequest };
