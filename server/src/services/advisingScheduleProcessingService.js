const mongoose = require("mongoose");
const User = require("../models/User");
const Advisor = require("../models/Advisor");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const BachelorOffering = require("../models/BachelorOffering");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const ScheduleActivity = require("../models/ScheduleActivity");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { mapOfferingGroup } = require("./courseOfferingService");
const { loadMandatoryCourseRecords, getMandatoryCourseCandidates,
  findMissingMandatoryCourseIssues } = require("./mandatoryCourseService");
const { timeToMinutes, overlaps } = require("../utils/timetable");
const {
  notifyStudentOnScheduleProcessed,
  notifyStudentOnScheduleReopened,
} = require("./notificationService");

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const REASON_LIMIT = 1000;

// Requirement 81: a schedule can be processed once the student has been able to
// review it (Requirement 80), or when the workflow is waiting only on processing.
const PROCESSABLE_STATUSES = ["READY_FOR_STUDENT_REVIEW", "READY_TO_PROCESS", "DEFERRED_TO_NEXT_INSTALLMENT"];
const COMPONENTS = [
  { type: "LECTURE", field: "lectureGroupNumber", hours: "lectureHours", label: "lecture" },
  { type: "TUTORIAL", field: "tutorialGroupNumber", hours: "tutorialHours", label: "tutorial" },
  { type: "LAB", field: "labGroupNumber", hours: "labHours", label: "lab" },
];
const DAY_LABEL = (day) => (day ? day.charAt(0) + day.slice(1).toLowerCase() : "");

const httpError = (statusCode, message, details) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
};

const withSession = (query, session) => (session ? query.session(session) : query);
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Same access rules as the other advising-draft actions: any active Advisor in
// the advising system, or an active Coordinator, may act on any advising student.
const loadStaffAndStudent = async (viewer, studentId) => {
  if (!["ADVISOR", "COORDINATOR"].includes(viewer?.role)) {
    throw httpError(403, "Only Advisors and Coordinators can process or reopen advising schedules.");
  }
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }
  const staff = await User.findById(viewer.id).select("role accountStatus fullName email").lean();
  if (!staff || staff.accountStatus !== "ACTIVE" || staff.role !== viewer.role) {
    throw httpError(403, "An active Advisor or Coordinator account is required.");
  }
  if (viewer.role === "ADVISOR") {
    const advisor = await Advisor.exists({ user: staff._id, advisingSystemStatus: "ACTIVE" });
    if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  }
  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "role accountStatus fullName")
    .lean();
  if (!student || student.user?.role !== "STUDENT") {
    throw httpError(404, `No advising student with ID ${studentId} was found.`);
  }
  return { staff, student };
};

const loadCurrentTerm = async (academicTermId) => {
  const term = await getCurrentActiveAcademicTerm();
  if (!term) throw httpError(503, "No active academic term is currently set.");
  if (academicTermId !== undefined && String(term._id) !== String(academicTermId).toLowerCase()) {
    throw httpError(409, "The academic term has changed. Reload the student's schedule and try again.");
  }
  return term;
};

const findAdvisingSchedule = (student, term, session) => withSession(Schedule.findOne({
  student: student._id, academicTerm: term._id, scheduleType: "ADVISING",
}), session).lean();

// Requirement 81: the same unresolved work that the workflow status reports as
// blocking (see deriveWorkflow) also blocks processing.
const findProcessingBlockers = async (student, term, session = null) => {
  const pendingSlotChanges = await withSession(SlotChangeRequest.find({ student: student._id, status: "PENDING" })
    .select("_id"), session).lean();
  const pendingRemovals = await withSession(MandatoryCourseRemovalRequest.find({ student: student._id, status: "PENDING" })
    .select("_id"), session).lean();
  const openExtraHours = await withSession(ExtraHoursRequest.find({
    student: student._id, academicTerm: term._id, requestStatus: "OPEN",
  }).select("decisionStatus settlementStatus settlementOption"), session).lean();

  const blockers = [];
  if (pendingSlotChanges.length) {
    blockers.push({ type: "SLOT_CHANGE_PENDING",
      message: `${plural(pendingSlotChanges.length, "slot-change request")} must be approved or rejected first.` });
  }
  if (pendingRemovals.length) {
    blockers.push({ type: "MANDATORY_REMOVAL_PENDING",
      message: `The Coordinator must decide ${plural(pendingRemovals.length, "mandatory-course removal request")} first.` });
  }
  const awaitingDecision = openExtraHours.filter((request) => request.decisionStatus === "PENDING").length;
  if (awaitingDecision) {
    blockers.push({ type: "EXTRA_HOURS_APPROVAL_PENDING",
      message: `The Coordinator must decide ${plural(awaitingDecision, "extra-hours request")} first.` });
  }
  const awaitingChoice = openExtraHours.filter((request) => request.decisionStatus === "APPROVED" &&
    request.settlementStatus === "AWAITING_PAYMENT_CHOICE").length;
  if (awaitingChoice) {
    blockers.push({ type: "PAYMENT_CHOICE_PENDING",
      message: `The student must choose how to settle ${plural(awaitingChoice, "approved extra-hours request")} first.` });
  }
  const retryableGatewayPayments = openExtraHours.filter((request) => request.decisionStatus === "APPROVED" &&
    request.settlementOption === "GATEWAY" && ["FAILED", "CANCELLED"].includes(request.settlementStatus)).length;
  if (retryableGatewayPayments) {
    blockers.push({ type: "GATEWAY_PAYMENT_PENDING",
      message: `The student must retry or otherwise resolve ${plural(retryableGatewayPayments, "failed or cancelled gateway payment")} first.` });
  }
  return blockers;
};

// Requirement 81 processes a valid schedule. These checks re-verify what the
// stored schedule itself can prove at processing time: every required lecture,
// tutorial and lab group is assigned and still offered, offerings are published
// in the schedule's term, no meetings clash and no assigned group is over capacity.
const findValidationIssues = async (schedule, student, session = null) => {
  const issues = [];
  if (!schedule.entries.length && !schedule.bachelorProject) {
    issues.push({ type: "NO_COURSES", message: "The schedule has no courses." });
    return issues;
  }
  const courses = await withSession(Course.find({ _id: { $in: schedule.entries.map((entry) => entry.course) } })
    .select("code lectureHours tutorialHours labHours"), session).lean();
  const offerings = await withSession(CourseOffering.find({ _id: { $in: schedule.entries.map((entry) => entry.courseOffering) } }),
    session).lean();
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  const offeringById = new Map(offerings.map((offering) => [String(offering._id), offering]));
  const meetings = [];

  for (const entry of schedule.entries) {
    const course = courseById.get(String(entry.course));
    const offering = offeringById.get(String(entry.courseOffering));
    const code = course?.code || "A course";
    if (!course || !offering || String(offering.course) !== String(entry.course) ||
        String(offering.academicTerm) !== String(schedule.academicTerm)) {
      issues.push({ type: "INVALID_OFFERING", message: `${code}: its course offering is missing or belongs to another term.` });
      continue;
    }
    if (offering.publicationStatus !== "PUBLISHED") {
      issues.push({ type: "UNPUBLISHED_OFFERING", message: `${code}: its course offering is not published.` });
    }
    const groups = (offering.groups || [])
      .map((group) => mapOfferingGroup(group, offering.groups, offering.eligibleGroups))
      .filter((group) => !group.major || group.major === student.major);
    for (const component of COMPONENTS) {
      const groupNumber = entry[component.field];
      if (groupNumber == null) {
        if (Number(course[component.hours] || 0) > 0) {
          issues.push({ type: "MISSING_SLOT", message: `${code}: no ${component.label} group is assigned.` });
        }
        continue;
      }
      const rows = groups.filter((group) => group.type === component.type && group.groupNumber === groupNumber);
      if (!rows.length) {
        issues.push({ type: "MISSING_SLOT", message: `${code}: ${component.label} group ${groupNumber} is no longer offered.` });
        continue;
      }
      for (const row of rows) {
        if (row.assignedStudentCount > row.maximumCapacity) {
          issues.push({ type: "CAPACITY", message: `${code}: ${component.label} group ${groupNumber} is over capacity.` });
        }
        meetings.push({ ...row, label: `${code} ${component.label} group ${groupNumber}` });
      }
    }
  }

  if (schedule.bachelorProject?.offering) {
    const bachelor = await withSession(BachelorOffering.findById(schedule.bachelorProject.offering), session).lean();
    if (!bachelor || String(bachelor.academicTerm) !== String(schedule.academicTerm)) {
      issues.push({ type: "INVALID_OFFERING", message: "The bachelor offering is missing or belongs to another term." });
    } else {
      meetings.push(...(bachelor.meetings || []).map((meeting) => ({ ...meeting, label: "Bachelor project meeting" })));
    }
  }

  const reported = new Set();
  meetings.forEach((left, index) => {
    for (const right of meetings.slice(index + 1)) {
      if (left.day !== right.day || left.label === right.label) continue;
      if (!overlaps({ start: timeToMinutes(left.startTime), end: timeToMinutes(left.endTime) },
        { start: timeToMinutes(right.startTime), end: timeToMinutes(right.endTime) })) continue;
      const message = `${left.label} clashes with ${right.label} on ${DAY_LABEL(left.day)}.`;
      if (!reported.has(message)) {
        reported.add(message);
        issues.push({ type: "CLASH", message });
      }
    }
  });
  return issues;
};

// Requirement 81: a legacy Ready status is not proof of course completeness.
// Recheck the same mandatory-course rules as requirement 80, without changing
// the timetable-only validator used while staff are still editing a draft.
const findProcessingValidationIssues = async (schedule, student, term, session = null) => {
  const [issues, academic] = await Promise.all([
    findValidationIssues(schedule, student, session),
    loadMandatoryCourseRecords(student._id, session),
  ]);
  if (academic.records.some((record) => !record.course || !record.academicTerm)) {
    issues.push({ type: "INVALID_ACADEMIC_HISTORY", message: "The academic history contains an invalid course or term reference and must be corrected before processing." });
    return issues;
  }
  const candidates = getMandatoryCourseCandidates(academic.records, academic.removals, term).candidates;
  if (!candidates.length) return issues;
  const offerings = await withSession(CourseOffering.find({ academicTerm: term._id,
    publicationStatus: "PUBLISHED", course: { $in: candidates.map((course) => course.courseId) } })
    .populate("course"), session).lean();
  issues.push(...findMissingMandatoryCourseIssues({ ...academic, student, schedule, term, offerings }));
  return issues;
};

// Requirement 123: every processing and reopening is recorded automatically in
// the same transaction as the schedule change, with a snapshot of the staff
// member and the schedule version that resulted from the action.
const recordActivity = (session, { schedule, action, staff, occurredAt, reason }) =>
  ScheduleActivity.create([{
    student: schedule.student,
    schedule: schedule._id,
    action,
    scheduleVersion: schedule.version,
    staff: { user: staff._id, fullName: staff.fullName, email: staff.email, role: staff.role },
    ...(reason ? { reopeningReason: reason } : {}),
    occurredAt,
  }], { session });

const scheduleSummary = (schedule) => ({
  id: String(schedule._id),
  academicTerm: String(schedule.academicTerm),
  status: schedule.status,
  version: schedule.version,
  processedAt: schedule.processedAt || null,
  reopenedAt: schedule.reopenedAt || null,
  reopenReason: schedule.reopenReason || "",
});

// What the processing panel needs: the current state, and every reason the
// schedule cannot be processed or reopened right now.
const getScheduleProcessingStatus = async (viewer, studentId) => {
  const { student } = await loadStaffAndStudent(viewer, studentId);
  const term = await loadCurrentTerm();
  const schedule = await findAdvisingSchedule(student, term);
  if (!schedule) {
    return { schedule: null, canProcess: false, canReopen: false, blockers: [], validationIssues: [],
      message: "This student has no advising schedule for the current term." };
  }
  const processable = PROCESSABLE_STATUSES.includes(schedule.status);
  const [blockers, validationIssues] = processable
    ? await Promise.all([findProcessingBlockers(student, term), findProcessingValidationIssues(schedule, student, term)])
    : [[], []];
  return {
    schedule: scheduleSummary(schedule),
    canProcess: processable && !blockers.length && !validationIssues.length,
    canReopen: schedule.status === "PROCESSED",
    blockers,
    validationIssues,
  };
};

const requireVersion = (version) => {
  if (!Number.isInteger(version) || version < 1) throw httpError(400, "The current schedule version is required.");
};
const requireTermId = (academicTermId) => {
  if (typeof academicTermId !== "string" || !OBJECT_ID_PATTERN.test(academicTermId)) {
    throw httpError(400, "A valid academic term identifier is required.");
  }
};

// Requirement 81: finalize the schedule. The status check, blockers, validation
// and the write run in one transaction; the write also requires the version
// that was read, so a concurrent slot-change submission or decision (which
// writes the same schedule document) either completes first and blocks
// processing, or is refused because the schedule is no longer under review.
const processAdvisingSchedule = async (viewer, studentId, input = {}) => {
  const { academicTerm, version } = input;
  requireTermId(academicTerm);
  requireVersion(version);
  const { staff, student } = await loadStaffAndStudent(viewer, studentId);
  const term = await loadCurrentTerm(academicTerm);

  const session = await mongoose.startSession();
  let processed;
  try {
    await session.withTransaction(async () => {
      const schedule = await findAdvisingSchedule(student, term, session);
      if (!schedule) throw httpError(404, "This student has no advising schedule for the current term.");
      if (schedule.status === "PROCESSED") throw httpError(409, "This schedule has already been processed.");
      if (!PROCESSABLE_STATUSES.includes(schedule.status)) {
        throw httpError(409, "Only a completed schedule that is Ready for Student Review can be processed.");
      }
      if (schedule.version !== version) {
        throw httpError(409, "The schedule has changed. Reload it before processing.");
      }
      const blockers = await findProcessingBlockers(student, term, session);
      if (blockers.length) {
        throw httpError(409, `The schedule cannot be processed yet. ${blockers.map((item) => item.message).join(" ")}`,
          { blockers, validationIssues: [] });
      }
      const validationIssues = await findProcessingValidationIssues(schedule, student, term, session);
      if (validationIssues.length) {
        throw httpError(409, "The schedule has validation issues that must be fixed before processing.",
          { blockers: [], validationIssues });
      }
      processed = await Schedule.findOneAndUpdate(
        { _id: schedule._id, status: schedule.status, version },
        { $set: { status: "PROCESSED", processedAt: new Date(), lastUpdatedBy: staff._id }, $inc: { version: 1 } },
        { session, returnDocument: "after", runValidators: true }
      ).lean();
      if (!processed) throw httpError(409, "The schedule has changed. Reload it before processing.");
      await recordActivity(session, { schedule: processed, action: "PROCESSED", staff, occurredAt: processed.processedAt });
    });
  } finally {
    await session.endSession();
  }

  if (processed && student) {
    try {
      await notifyStudentOnScheduleProcessed({
        studentObjectId: student._id,
        studentUserId: student.user,
        scheduleId: processed._id,
        termSeason: term.season,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on schedule processed:", notifErr);
    }
  }

  return { message: "The schedule has been processed and is now final.", schedule: scheduleSummary(processed) };
};

// Requirement 82: reopen a processed schedule with a required reason. It
// returns to Draft, which the student schedule endpoints already hide until it
// is marked Ready for Student Review again.
const reopenAdvisingSchedule = async (viewer, studentId, input = {}) => {
  const { academicTerm, version } = input;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  requireTermId(academicTerm);
  requireVersion(version);
  if (!reason) throw httpError(400, "A reason is required to reopen the schedule.");
  if (reason.length > REASON_LIMIT) throw httpError(400, `The reason must be at most ${REASON_LIMIT} characters.`);
  const { staff, student } = await loadStaffAndStudent(viewer, studentId);
  const term = await loadCurrentTerm(academicTerm);

  const schedule = await findAdvisingSchedule(student, term);
  if (!schedule) throw httpError(404, "This student has no advising schedule for the current term.");
  if (schedule.status !== "PROCESSED") throw httpError(409, "Only a processed schedule can be reopened.");
  if (schedule.version !== version) throw httpError(409, "The schedule has changed. Reload it before reopening.");

  const session = await mongoose.startSession();
  let reopened;
  try {
    await session.withTransaction(async () => {
      reopened = await Schedule.findOneAndUpdate(
        { _id: schedule._id, status: "PROCESSED", version },
        {
          $set: { status: "DRAFT", reopenedAt: new Date(), reopenReason: reason, lastUpdatedBy: staff._id },
          $unset: { readyForStudentReviewAt: "" },
          $inc: { version: 1 },
        },
        { session, returnDocument: "after", runValidators: true }
      ).lean();
      if (!reopened) throw httpError(409, "The schedule has changed. Reload it before reopening.");
      await recordActivity(session, { schedule: reopened, action: "REOPENED", staff, occurredAt: reopened.reopenedAt, reason });
    });
  } finally {
    await session.endSession();
  }

  if (reopened && student) {
    try {
      await notifyStudentOnScheduleReopened({
        studentObjectId: student._id,
        studentUserId: student.user,
        scheduleId: reopened._id,
        reason,
        termSeason: term.season,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on schedule reopened:", notifErr);
    }
  }

  return { message: "The schedule has been reopened and returned to Draft.", schedule: scheduleSummary(reopened) };
};

module.exports = {
  PROCESSABLE_STATUSES,
  findProcessingBlockers,
  findValidationIssues,
  getScheduleProcessingStatus,
  processAdvisingSchedule,
  reopenAdvisingSchedule,
};
