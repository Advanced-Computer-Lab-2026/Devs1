const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const AcademicRecord = require("../models/AcademicRecord");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { calculateGpa, standingForGpa } = require("./gpaService");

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

// Request types an advising student can have waiting (requirement 52).
const PENDING_REQUEST_TYPES = {
  SLOT_CHANGE: "Slot change",
  MANDATORY_REMOVAL: "Mandatory-course removal",
  EXTRA_HOURS: "Extra hours",
};

const ADVISING_REASONS = {
  PROBATION: "Probation",
  MORE_THAN_TWO_FAILED_COURSES: "More than two failed courses",
  UNATTENDED_COURSES: "Unattended courses",
  UNDECLARED_MAJOR: "Undeclared major",
  TRANSFER_STUDENT: "Transfer student",
};

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const titleCase = (value) => value.charAt(0) + value.slice(1).toLowerCase();

// Builds one row per advising student, with the advisor, workflow, pending
// requests and last update time, from a single batch of queries.
const buildAdvisingRows = async (students, term, currentAdvisorId) => {
  const studentIds = students.map((student) => student._id);

  const [assignments, schedules, slotChanges, removals, extraHours] = await Promise.all([
    AdvisorAssignment.find({ student: { $in: studentIds }, status: "ACTIVE" })
      .populate({ path: "advisor", populate: { path: "user", select: "fullName email" } })
      .lean(),
    term
      ? Schedule.find({ student: { $in: studentIds }, academicTerm: term._id }).lean()
      : [],
    SlotChangeRequest.find({ student: { $in: studentIds }, status: "PENDING" })
      .populate("course", "code name")
      .lean(),
    MandatoryCourseRemovalRequest.find({ student: { $in: studentIds }, status: "PENDING" })
      .populate("course", "code name")
      .lean(),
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

  const courseSummary = (course) => (course ? { code: course.code, name: course.name } : null);

  return students
    .filter((student) => student.user)
    .map((student) => {
      const key = String(student._id);
      const assignment = assignmentByStudent.get(key);
      const schedule = scheduleByStudent.get(key);
      const pendingSlotChanges = slotChangesByStudent.get(key) || [];
      const pendingRemovals = removalsByStudent.get(key) || [];
      const extraHoursRequests = extraHoursByStudent.get(key) || [];
      const advisor = toAdvisorSummary(assignment);

      const pendingRequests = [
        ...pendingSlotChanges.map((request) => ({
          type: "SLOT_CHANGE",
          course: courseSummary(request.course),
          detail: `${titleCase(request.componentType)} slot change`,
          submittedAt: request.submittedAt || request.createdAt,
        })),
        ...pendingRemovals.map((request) => ({
          type: "MANDATORY_REMOVAL",
          course: courseSummary(request.course),
          detail: request.reason,
          submittedAt: request.submittedAt || request.createdAt,
        })),
        ...extraHoursRequests
          .filter((request) => request.decisionStatus === "PENDING")
          .map((request) => ({
            type: "EXTRA_HOURS",
            course: null,
            detail: `${request.totalRequestedHours} extra credit hours requested`,
            submittedAt: request.submittedAt || request.createdAt,
          })),
      ];

      return {
        id: key,
        studentId: student.studentId,
        fullName: student.user.fullName,
        email: student.user.email,
        faculty: student.faculty,
        major: student.major,
        currentSemester: student.currentSemester,
        gpa: student.gpa,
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
        pendingRequestTypes: [...new Set(pendingRequests.map((request) => request.type))],
        pendingRequests,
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
};

const includesText = (value, query) => String(value || "").toLowerCase().includes(query);

// Requirement 51: one query matched against the student ID, full name or GUC
// email of every advising student, whichever Advisor they belong to. An ID
// typed without its dash (6412345 for 64-12345) still matches.
const searchRows = (rows, search) => {
  const query = String(search || "").trim().toLowerCase();
  if (!query) return rows;
  const idDigits = /^[\d\s-]+$/.test(query) ? query.replace(/\D/g, "") : "";
  return rows.filter(
    (row) =>
      includesText(row.studentId, query) ||
      (idDigits && row.studentId.replace(/\D/g, "").includes(idDigits)) ||
      includesText(row.fullName, query) ||
      includesText(row.email, query)
  );
};

// Requirement 52: every filter is optional and they combine. The advisor filter
// takes "me" (My assigned students), "unassigned" or an advisor id.
const filterRows = (rows, filters) => {
  let result = rows;

  if (filters.advisor === "me") {
    result = result.filter((row) => row.isMyStudent);
  } else if (filters.advisor === "unassigned") {
    result = result.filter((row) => !row.advisor);
  } else if (filters.advisor) {
    result = result.filter((row) => row.advisor?.id === filters.advisor);
  }

  if (filters.major) {
    result = result.filter((row) => row.major === String(filters.major).toUpperCase());
  }
  if (filters.advisingReason) {
    result = result.filter((row) => row.advisingReasons.includes(filters.advisingReason));
  }
  if (filters.scheduleStatus) {
    result = result.filter((row) => row.workflow.status === filters.scheduleStatus);
  }
  if (filters.pendingRequestType === "NONE") {
    result = result.filter((row) => row.pendingRequestTypes.length === 0);
  } else if (filters.pendingRequestType) {
    result = result.filter((row) => row.pendingRequestTypes.includes(filters.pendingRequestType));
  }

  return result;
};

const termSummary = (term) =>
  term ? { id: String(term._id), academicYear: term.academicYear, season: term.season } : null;

const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));

// Requirements 50-52. List rows leave out the request details, which only the
// advising details page (requirement 53) shows.
const listAdvisingStudents = async ({ currentAdvisorId, filters = {} } = {}) => {
  const term = await getCurrentActiveAcademicTerm();

  const [students, advisors] = await Promise.all([
    Student.find({ studentType: "ADVISING", enrollmentStatus: "ACTIVE" })
      .populate("user", "fullName email accountStatus")
      .sort({ studentId: 1 })
      .lean(),
    Advisor.find({ advisingSystemStatus: "ACTIVE" }).populate("user", "fullName email").lean(),
  ]);

  const allRows = await buildAdvisingRows(students, term, currentAdvisorId);
  const rows = filterRows(searchRows(allRows, filters.search), filters);

  // The Advisor filter offers every Advisor in the advising system, plus any
  // removed Advisor whose assignments are still active, so every student shown
  // can be filtered by the Advisor listed next to them.
  const advisorOptions = new Map(
    advisors
      .filter((advisor) => advisor.user)
      .map((advisor) => [
        String(advisor._id),
        { id: String(advisor._id), fullName: advisor.user.fullName, email: advisor.user.email, removed: false },
      ])
  );
  for (const row of allRows) {
    if (row.advisor && !advisorOptions.has(row.advisor.id)) {
      advisorOptions.set(row.advisor.id, {
        id: row.advisor.id,
        fullName: row.advisor.fullName,
        email: row.advisor.email,
        removed: true,
      });
    }
  }

  return {
    academicTerm: termSummary(term),
    total: allRows.length,
    students: rows.map(({ pendingRequests, ...row }) => row),
    filterOptions: {
      advisors: [...advisorOptions.values()]
        .map((advisor) => ({
          ...advisor,
          isMe: Boolean(currentAdvisorId && advisor.id === String(currentAdvisorId)),
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      advisingReasons: toOptions(ADVISING_REASONS),
      scheduleStatuses: Object.entries(WORKFLOW).map(([value, { label }]) => ({ value, label })),
      pendingRequestTypes: toOptions(PENDING_REQUEST_TYPES),
    },
  };
};

// Requirement 53: the advising details of one student opened from the results.
// Any Advisor may open any advising student, not only their own.
const getAdvisingStudentDetails = async (studentId, { currentAdvisorId } = {}) => {
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }

  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "fullName email accountStatus")
    .lean();
  if (!student || !student.user) {
    throw httpError(404, `No advising student with ID ${studentId} was found.`);
  }

  const [term, records] = await Promise.all([
    getCurrentActiveAcademicTerm(),
    AcademicRecord.find({ student: student._id, status: { $ne: "CURRENT" } })
      .populate("academicTerm", "academicYear season")
      .lean(),
  ]);
  const [row] = await buildAdvisingRows([student], term, currentAdvisorId);

  // GPA and standing come from the transcript, like the academic history page,
  // so the two pages always agree; the stored value is only a fallback.
  const gpa = calculateGpa(
    records
      .filter((record) => record.academicTerm)
      .map((record) => ({
        courseKey: String(record.course),
        grade: record.grade,
        creditHours: record.creditHours,
        academicYear: record.academicTerm.academicYear,
        season: record.academicTerm.season,
        attemptType: record.attemptType,
      }))
  );

  return {
    academicTerm: termSummary(term),
    student: {
      ...row,
      gpa: gpa ?? row.gpa,
      academicStanding: gpa === null ? row.academicStanding : standingForGpa(gpa),
      enrollmentStatus: student.enrollmentStatus,
    },
    labels: {
      advisingReasons: ADVISING_REASONS,
      pendingRequestTypes: PENDING_REQUEST_TYPES,
    },
  };
};

module.exports = {
  listAdvisingStudents,
  getAdvisingStudentDetails,
  deriveWorkflow,
};
