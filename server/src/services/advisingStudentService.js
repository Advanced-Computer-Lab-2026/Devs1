const Student = require("../models/Student");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");

// Requirement 50. The workflow status is never chosen by an Advisor; it is
// derived from the student's schedule for the current term and from any
// approvals, settlement decisions or change requests still waiting on someone.
const WORKFLOW = {
  NOT_STARTED: {
    label: "Not started",
    blockingStep: "Advisor to create a draft schedule",
    waitingOn: "ADVISOR",
  },
  DRAFT: {
    label: "Draft",
    blockingStep: "Advisor to complete the draft and send it for student review",
    waitingOn: "ADVISOR",
  },
  REOPENED: {
    label: "Reopened",
    blockingStep: "Advisor to update the reopened schedule",
    waitingOn: "ADVISOR",
  },
  READY_FOR_STUDENT_REVIEW: {
    label: "Ready for student review",
    blockingStep: "Student to review the completed schedule",
    waitingOn: "STUDENT",
  },
  CHANGE_REQUEST_PENDING: {
    label: "Change request pending",
    blockingStep: "Advisor or Coordinator to resolve pending slot-change requests",
    waitingOn: "ADVISOR",
  },
  PENDING_APPROVAL: {
    label: "Pending approval",
    blockingStep: "Coordinator to decide on the extra-hours request",
    waitingOn: "COORDINATOR",
  },
  AWAITING_PAYMENT_CHOICE: {
    label: "Awaiting payment choice",
    blockingStep: "Student to choose how to settle the approved extra hours",
    waitingOn: "STUDENT",
  },
  DEFERRED_TO_NEXT_INSTALLMENT: {
    label: "Deferred to next installment",
    blockingStep: "Advisor or Coordinator to process the schedule",
    waitingOn: "ADVISOR",
  },
  READY_TO_PROCESS: {
    label: "Ready to process",
    blockingStep: "Advisor or Coordinator to process the schedule",
    waitingOn: "ADVISOR",
  },
  PROCESSED: {
    label: "Processed",
    blockingStep: null,
    waitingOn: null,
  },
};

const latestDate = (...dates) =>
  dates
    .filter(Boolean)
    .reduce((latest, date) => (!latest || date > latest ? date : latest), null);

const groupByStudent = (documents) => {
  const grouped = new Map();
  for (const document of documents) {
    const key = String(document.student);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(document);
  }
  return grouped;
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Pending work outranks the stored schedule status, because it is what actually
// stops the schedule from moving forward. A mandatory-course removal blocks the
// draft itself, so it is checked first.
const deriveWorkflow = ({
  schedule,
  pendingSlotChanges = [],
  pendingRemovals = [],
  extraHoursRequests = [],
}) => {
  const scheduleStatus = schedule?.status || "NOT_STARTED";

  if (scheduleStatus === "PROCESSED") {
    return { status: "PROCESSED", ...WORKFLOW.PROCESSED };
  }

  if (pendingRemovals.length > 0) {
    const status = scheduleStatus === "NOT_STARTED" ? "NOT_STARTED" : "DRAFT";
    return {
      status,
      label: WORKFLOW[status].label,
      blockingStep: `Coordinator to decide on ${plural(pendingRemovals.length, "mandatory-course removal request")}`,
      waitingOn: "COORDINATOR",
    };
  }

  const awaitingDecision = extraHoursRequests.find(
    (request) => request.decisionStatus === "PENDING"
  );
  if (awaitingDecision) {
    return { status: "PENDING_APPROVAL", ...WORKFLOW.PENDING_APPROVAL };
  }

  const awaitingSettlement = extraHoursRequests.find(
    (request) =>
      request.decisionStatus === "APPROVED" &&
      request.settlementStatus === "AWAITING_PAYMENT_CHOICE"
  );
  if (awaitingSettlement) {
    return { status: "AWAITING_PAYMENT_CHOICE", ...WORKFLOW.AWAITING_PAYMENT_CHOICE };
  }

  if (pendingSlotChanges.length > 0) {
    return {
      status: "CHANGE_REQUEST_PENDING",
      label: WORKFLOW.CHANGE_REQUEST_PENDING.label,
      blockingStep: `Advisor or Coordinator to resolve ${plural(pendingSlotChanges.length, "pending slot-change request")}`,
      waitingOn: "ADVISOR",
    };
  }

  const workflow = WORKFLOW[scheduleStatus] || WORKFLOW.NOT_STARTED;
  return { status: WORKFLOW[scheduleStatus] ? scheduleStatus : "NOT_STARTED", ...workflow };
};

const toAdvisorSummary = (assignment) => {
  const advisorUser = assignment?.advisor?.user;
  if (!advisorUser) return null;

  return {
    id: String(assignment.advisor._id),
    fullName: advisorUser.fullName,
    email: advisorUser.email,
    assignedAt: assignment.assignedAt,
  };
};

const listAdvisingStudents = async ({ currentAdvisorId } = {}) => {
  const term = await getCurrentActiveAcademicTerm();

  const students = await Student.find({
    studentType: "ADVISING",
    enrollmentStatus: "ACTIVE",
  })
    .populate("user", "fullName email accountStatus")
    .sort({ studentId: 1 })
    .lean();

  const studentIds = students.map((student) => student._id);

  const [assignments, schedules, slotChanges, removals, extraHours] = await Promise.all([
    AdvisorAssignment.find({ student: { $in: studentIds }, status: "ACTIVE" })
      .populate({ path: "advisor", populate: { path: "user", select: "fullName email" } })
      .lean(),
    term
      ? Schedule.find({ student: { $in: studentIds }, academicTerm: term._id }).lean()
      : [],
    SlotChangeRequest.find({ student: { $in: studentIds }, status: "PENDING" }).lean(),
    MandatoryCourseRemovalRequest.find({ student: { $in: studentIds }, status: "PENDING" }).lean(),
    term
      ? ExtraHoursRequest.find({
          student: { $in: studentIds },
          academicTerm: term._id,
          requestStatus: "OPEN",
        }).lean()
      : [],
  ]);

  const assignmentByStudent = new Map(
    assignments.map((assignment) => [String(assignment.student), assignment])
  );
  const scheduleByStudent = new Map(
    schedules.map((schedule) => [String(schedule.student), schedule])
  );
  const slotChangesByStudent = groupByStudent(slotChanges);
  const removalsByStudent = groupByStudent(removals);
  const extraHoursByStudent = groupByStudent(extraHours);

  const rows = students
    .filter((student) => student.user)
    .map((student) => {
      const key = String(student._id);
      const assignment = assignmentByStudent.get(key);
      const schedule = scheduleByStudent.get(key);
      const pendingSlotChanges = slotChangesByStudent.get(key) || [];
      const pendingRemovals = removalsByStudent.get(key) || [];
      const extraHoursRequests = extraHoursByStudent.get(key) || [];
      const advisor = toAdvisorSummary(assignment);

      return {
        id: key,
        studentId: student.studentId,
        fullName: student.user.fullName,
        email: student.user.email,
        major: student.major,
        currentSemester: student.currentSemester,
        academicStanding: student.academicStanding,
        advisingReasons: student.advisingReasons || [],
        advisor,
        isMyStudent: Boolean(
          advisor && currentAdvisorId && advisor.id === String(currentAdvisorId)
        ),
        workflow: deriveWorkflow({
          schedule,
          pendingSlotChanges,
          pendingRemovals,
          extraHoursRequests,
        }),
        lastUpdatedAt: latestDate(
          student.updatedAt,
          assignment?.updatedAt,
          schedule?.updatedAt,
          ...pendingSlotChanges.map((request) => request.updatedAt),
          ...pendingRemovals.map((request) => request.updatedAt),
          ...extraHoursRequests.map((request) => request.updatedAt)
        ),
      };
    });

  return {
    academicTerm: term
      ? { id: String(term._id), academicYear: term.academicYear, season: term.season }
      : null,
    students: rows,
  };
};

module.exports = {
  listAdvisingStudents,
  deriveWorkflow,
};
