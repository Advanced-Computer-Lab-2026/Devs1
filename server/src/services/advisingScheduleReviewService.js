const mongoose = require("mongoose");
const User = require("../models/User");
const Advisor = require("../models/Advisor");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const AcademicRecord = require("../models/AcademicRecord");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const BachelorOffering = require("../models/BachelorOffering");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { getDeadlineStatus } = require("./deadlineService");
const { validateDraftCoursesForReview } = require("./advisingStudentService");
const { findProcessingBlockers, findValidationIssues } = require("./advisingScheduleProcessingService");
const { buildCurriculumWarnings, mapOfferingGroup } = require("./courseOfferingService");
const { bachelorProjectTakenInTerm, evaluateBachelorEligibility } = require("./bachelorProjectService");
const { overlaps, timeToMinutes } = require("../utils/timetable");
const { notifyStudentOnAdvisingReview, notifyAssignedAdvisorOnScheduleChange } = require("./notificationService");

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const COMPONENTS = [
  { type: "LECTURE", field: "lectureGroupNumber", hours: "lectureHours" },
  { type: "TUTORIAL", field: "tutorialGroupNumber", hours: "tutorialHours" },
  { type: "LAB", field: "labGroupNumber", hours: "labHours" },
];
const withSession = (query, session) => session ? query.session(session) : query;
const httpError = (statusCode, message, details) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
};
const scheduleSummary = (schedule) => schedule ? {
  id: String(schedule._id),
  academicTerm: String(schedule.academicTerm),
  status: schedule.status,
  version: schedule.version,
  readyForStudentReviewAt: schedule.readyForStudentReviewAt || null,
} : null;

// Requirement 80: use the existing staff scope and persisted identities. The
// transaction reloads these inputs rather than trusting a readiness preview.
const loadContext = async (viewer, studentId, academicTerm, session = null) => {
  if (!["ADVISOR", "COORDINATOR"].includes(viewer?.role) || !OBJECT_ID_PATTERN.test(String(viewer?.id))) {
    throw httpError(403, "Only active Advisors and Coordinators can mark advising schedules ready for review.");
  }
  if (!/^\d{2}-\d{5}$/.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }
  const staff = await withSession(User.findById(viewer.id).select("role accountStatus"), session).lean();
  if (!staff || staff.accountStatus !== "ACTIVE" || staff.role !== viewer.role) {
    throw httpError(403, "An active Advisor or Coordinator account is required.");
  }
  if (viewer.role === "ADVISOR" && !await withSession(Advisor.exists({ user: staff._id, advisingSystemStatus: "ACTIVE" }), session)) {
    throw httpError(403, "You are not currently part of the advising system.");
  }
  const student = await withSession(Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "role accountStatus"), session).lean();
  if (!student || student.user?.role !== "STUDENT") {
    throw httpError(404, `No advising student with ID ${studentId} was found.`);
  }
  const term = await getCurrentActiveAcademicTerm(new Date(), session);
  if (!term) throw httpError(503, "No active academic term is currently set.");
  if (academicTerm !== undefined && String(term._id) !== academicTerm.toLowerCase()) {
    throw httpError(409, "The academic term has changed. Reload the student's schedule and try again.");
  }
  const schedule = await withSession(Schedule.findOne({ student: student._id, academicTerm: term._id,
    scheduleType: "ADVISING" }), session).lean();
  return { staff, student, term, schedule, session };
};

const loadCourseContext = async (context) => {
  const { student, term, session } = context;
  const records = await withSession(AcademicRecord.find({ student: student._id })
    .populate("academicTerm", "academicYear season")
    .populate("course", "code name courseType creditHours offeringSeasons"), session).lean();
  const removals = await withSession(MandatoryCourseRemovalRequest.find({ student: student._id,
    status: { $in: ["APPROVED", "PENDING"] } }).sort({ decidedAt: 1, submittedAt: 1 }), session).lean();
  const allOfferings = await withSession(CourseOffering.find({ $or: [
    { academicTerm: term._id, publicationStatus: "PUBLISHED" },
    { _id: { $in: context.schedule.entries.map((entry) => entry.courseOffering) } },
  ] }).populate("course"), session).lean();
  // Requirement 80: nullable legacy subdocuments are accepted by some schema
  // paths. Do not let them crash shared eligibility/timetable projections.
  const validRows = (rows) => Array.isArray(rows) && rows.every((row) => row && typeof row === "object");
  const invalidOfferingIds = new Set(allOfferings.filter((offering) =>
    !validRows(offering.groups) || !validRows(offering.eligibleGroups) || !validRows(offering.instructors))
    .map((offering) => String(offering._id)));
  const offerings = allOfferings.filter((offering) => !invalidOfferingIds.has(String(offering._id)) &&
    offering.publicationStatus === "PUBLISHED" && String(offering.academicTerm) === String(term._id));
  return { ...context, records, removals, offerings, invalidOfferingIds };
};

// Requirement 80 adds complete logical groups and their pairings to the shared
// processing checks. Assigned full groups are valid; this action reserves no seats.
const findSlotCompletionIssues = async (context, courses) => {
  const { schedule, student, session } = context;
  const issues = [];
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  for (const entry of schedule.entries) {
    const course = courseById.get(String(entry.course));
    const offering = context.offerings.find((item) => String(item._id) === String(entry.courseOffering));
    if (!course || !offering) continue; // The shared course/reference checks report these.
    try {
      await new CourseOffering({ ...offering, course: course._id }).validate();
    } catch (error) {
      if (error.name !== "ValidationError") throw error;
      issues.push({ type: "INVALID_SLOT", message: `${course.code}: the offering contains invalid timetable data.` });
      continue;
    }
    const warnings = buildCurriculumWarnings(course, offering.groups, offering.eligibleGroups);
    for (const message of warnings) issues.push({ type: "INCOMPLETE_SLOTS", message: `${course.code}: ${message}` });
    const groups = offering.groups.map((group) => mapOfferingGroup(group, offering.groups, offering.eligibleGroups))
      .filter((group) => !group.major || group.major === student.major);
    for (const component of COMPONENTS) {
      const number = entry[component.field];
      if (number != null && (!Number.isSafeInteger(number) || number < 1 || !(course[component.hours] > 0))) {
        issues.push({ type: "INVALID_SLOT", message: `${course.code}: the selected ${component.type.toLowerCase()} group is invalid.` });
      }
      const rows = groups.filter((group) => group.type === component.type && group.groupNumber === number);
      if (component.type === "TUTORIAL" && rows.some((row) => row.lectureGroupNumber !== entry.lectureGroupNumber)) {
        issues.push({ type: "SLOT_PAIRING", message: `${course.code}: the tutorial must belong to the selected lecture group.` });
      }
      for (let index = 0; index < rows.length; index += 1) {
        if (rows.slice(index + 1).some((right) => rows[index].day === right.day && overlaps(
          { start: timeToMinutes(rows[index].startTime), end: timeToMinutes(rows[index].endTime) },
          { start: timeToMinutes(right.startTime), end: timeToMinutes(right.endTime) }
        ))) issues.push({ type: "CLASH", message: `${course.code}: rows of the selected ${component.type.toLowerCase()} group overlap.` });
      }
    }
    if (course.tutorialHours > 0 && course.labHours > 0 && entry.tutorialGroupNumber !== entry.labGroupNumber) {
      issues.push({ type: "SLOT_PAIRING", message: `${course.code}: tutorial and lab groups must be paired.` });
    }
  }
  if (bachelorProjectTakenInTerm(schedule, context.term)) {
    const offering = schedule.bachelorProject.offering && await withSession(BachelorOffering.findById(schedule.bachelorProject.offering)
      .populate("bachelorProject"), session).lean();
    if (!offering?.bachelorProject || offering.publicationStatus !== "PUBLISHED" ||
        String(offering.academicTerm) !== String(context.term._id) || String(offering.assignedStudent) !== String(student._id) ||
        !offering.bachelorProject.majors?.includes(student.major)) {
      issues.push({ type: "BACHELOR_OFFERING", message: "Choose a published bachelor offering assigned to this student in the current term." });
    } else if (!Array.isArray(offering.meetings) || offering.meetings.length < 1 ||
        offering.meetings.length > BachelorOffering.MAX_MEETINGS_PER_WEEK ||
        offering.meetings.some((meeting) => !meeting || typeof meeting !== "object")) {
      issues.push({ type: "BACHELOR_MEETINGS", message: "The bachelor offering must have valid weekly supervisor meetings." });
    } else {
      try {
        await new BachelorOffering({ ...offering, bachelorProject: offering.bachelorProject._id }).validate();
      } catch (error) {
        if (error.name !== "ValidationError") throw error;
        issues.push({ type: "BACHELOR_MEETINGS", message: "The bachelor offering must have valid weekly supervisor meetings." });
      }
    }
    const catalogue = await withSession(Course.find({ faculty: student.faculty }), session).lean();
    const eligibility = evaluateBachelorEligibility({ student, records: context.records, catalogue });
    for (const message of eligibility.reasons) issues.push({ type: "BACHELOR_ELIGIBILITY", message });
  } else if (schedule.bachelorProject?.offering) {
    issues.push({ type: "BACHELOR_OFFERING", message: "A bachelor offering can only be assigned when the project is taken in this term." });
  }
  return issues;
};

const validateReadiness = async (context) => {
  const { student, schedule, term } = context;
  const blockers = [];
  const validationIssues = [];
  if (student.enrollmentStatus !== "ACTIVE" || student.user.accountStatus !== "ACTIVE") {
    blockers.push({ type: "INACTIVE_STUDENT", message: "The student and their account must be active before sharing the schedule." });
  }
  if (!getDeadlineStatus(term).advising.isOpen) {
    blockers.push({ type: "ADVISING_CLOSED", message: "The schedule can be shared for review only during the advising period." });
  }
  if (!Number.isSafeInteger(schedule.version) || schedule.version < 1 || !Number.isSafeInteger(schedule.version + 1)) {
    validationIssues.push({ type: "INVALID_VERSION", message: "The schedule version has reached its supported limit or needs correction." });
  }
  if (!Array.isArray(schedule.entries) || schedule.entries.some((entry) => !entry)) {
    validationIssues.push({ type: "INVALID_COURSE_ENTRY", message: "The schedule contains invalid course entries and must be corrected." });
    return { blockers, validationIssues, extraHoursRequestIds: [] };
  }
  try {
    await new Schedule(schedule).validate();
  } catch (error) {
    if (error.name !== "ValidationError") throw error;
    validationIssues.push({ type: "INVALID_SCHEDULE", message: "The stored schedule contains invalid data and must be corrected." });
    return { blockers, validationIssues, extraHoursRequestIds: [] };
  }
  blockers.push(...await findProcessingBlockers(student, term, context.session));
  if (!schedule.entries.length && !bachelorProjectTakenInTerm(schedule, term)) {
    validationIssues.push({ type: "NO_COURSES", message: "Select courses or a bachelor project taken in this term before sharing the schedule." });
  }
  const courseContext = await loadCourseContext(context);
  const academic = await validateDraftCoursesForReview(courseContext);
  validationIssues.push(...academic.issues);
  const malformedSelected = schedule.entries.some((entry) => courseContext.invalidOfferingIds.has(String(entry.courseOffering)));
  if (malformedSelected) {
    validationIssues.push({ type: "INVALID_SLOT", message: "A selected offering contains invalid timetable data and must be corrected." });
  } else {
    // An offering attached to a planned future project is invalid here and must
    // not contribute meetings to this term's shared clash calculation.
    const timetableSchedule = schedule.bachelorProject?.offering && !bachelorProjectTakenInTerm(schedule, term)
      ? { ...schedule, bachelorProject: undefined } : schedule;
    validationIssues.push(...await findValidationIssues(timetableSchedule, student, context.session));
  }
  validationIssues.push(...await findSlotCompletionIssues(courseContext, academic.courses));
  return { blockers, validationIssues, extraHoursRequestIds: academic.extraHoursRequestIds };
};

// Requirement 80: the preview is read-only and is never itself authorization
// to transition a draft; the write always repeats validation in its transaction.
const getScheduleReviewReadiness = async (viewer, studentId) => {
  const context = await loadContext(viewer, studentId);
  if (!context.schedule) return { schedule: null, canMarkReady: false, blockers: [], validationIssues: [],
    message: "This student has no advising schedule for the current term." };
  const result = context.schedule.status === "DRAFT" ? await validateReadiness(context) : { blockers: [], validationIssues: [] };
  return { schedule: scheduleSummary(context.schedule), canMarkReady: context.schedule.status === "DRAFT" &&
    !result.blockers.length && !result.validationIssues.length, blockers: result.blockers, validationIssues: result.validationIssues };
};

const markAdvisingScheduleReady = async (viewer, studentId, input = {}) => {
  const { academicTerm, version } = input || {};
  if (typeof academicTerm !== "string" || !OBJECT_ID_PATTERN.test(academicTerm) ||
      !Number.isSafeInteger(version) || version < 1) {
    throw httpError(400, "A valid academic term and current schedule version are required.");
  }
  if (!Number.isSafeInteger(version + 1)) throw httpError(409, "The schedule version has reached its supported limit.");
  const session = await mongoose.startSession();
  let ready;
  let student;
  let term;
  try {
    await session.withTransaction(async () => {
      const context = await loadContext(viewer, studentId, academicTerm, session);
      const { staff, schedule } = context;
      ({ student, term } = context);
      if (!schedule) throw httpError(404, "This student has no advising schedule for the current term.");
      if (schedule.status !== "DRAFT") throw httpError(409, "Only an open advising draft can be marked Ready for Student Review.");
      if (schedule.version !== version) throw httpError(409, "The draft has changed. Reload it before marking it ready for review.");
      // Serialize with mandatory-course removal decisions, including courses
      // not yet selected in this draft. A failed validation rolls this lock back.
      const locked = await Student.updateOne({ _id: student._id, __v: student.__v },
        { $inc: { __v: 1 } }, { session, timestamps: false, runValidators: true });
      if (locked.matchedCount !== 1) throw httpError(409, "The student's advising data has changed. Reload before sharing the schedule.");
      const result = await validateReadiness(context);
      if (result.blockers.length || result.validationIssues.length) {
        throw httpError(409, "Resolve all blocking requests and validation issues before marking the schedule ready for review.",
          { blockers: result.blockers, validationIssues: result.validationIssues });
      }
      // Paid refunds and deferred-charge cancellation write these same requests;
      // a concurrent reversal therefore retries validation instead of leaking a ready draft.
      for (const requestId of result.extraHoursRequestIds) {
        const approval = await ExtraHoursRequest.updateOne({ _id: requestId, student: student._id, academicTerm: term._id,
          requestStatus: "OPEN", decisionStatus: "APPROVED", settlementStatus: { $in: ["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"] } },
        { $inc: { __v: 1 } }, { session, timestamps: false, runValidators: true });
        if (approval.matchedCount !== 1) throw httpError(409, "An extra-hours approval has changed. Reload before sharing the schedule.");
      }
      ready = await Schedule.findOneAndUpdate({ _id: schedule._id, scheduleType: "ADVISING", status: "DRAFT", version },
        { $set: { status: "READY_FOR_STUDENT_REVIEW", readyForStudentReviewAt: new Date(), lastUpdatedBy: staff._id },
          $inc: { version: 1 } }, { session, new: true, runValidators: true }).lean();
      if (!ready) throw httpError(409, "The draft has changed. Reload it before marking it ready for review.");
    });
  } finally {
    await session.endSession();
  }

  if (ready && student) {
    try {
      await notifyStudentOnAdvisingReview({
        studentObjectId: student._id,
        studentUserId: student.user,
        studentId: student.studentId,
        termSeason: term.season,
        scheduleId: ready._id,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on advising review:", notifErr);
    }
  }

  if (ready && student) await notifyAssignedAdvisorOnScheduleChange({ actorUserId: viewer.id,
    studentObjectId: student._id, scheduleId: ready._id, type: "ADVISEE_SCHEDULE_READY",
    title: "Advisee schedule ready for review", message: `The schedule for student ${student.studentId} is ready for student review.` });

  return { message: "The schedule is Ready for Student Review. The student can view it and request slot changes before processing.",
    schedule: scheduleSummary(ready) };
};

module.exports = { getScheduleReviewReadiness, markAdvisingScheduleReady };
