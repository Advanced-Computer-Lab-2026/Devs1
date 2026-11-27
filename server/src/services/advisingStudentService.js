const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const GraduationPlan = require("../models/GraduationPlan");
const AcademicRecord = require("../models/AcademicRecord");
const SchedulingPreference = require("../models/SchedulingPreference");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const BachelorOffering = require("../models/BachelorOffering");
const { findValidationIssues } = require("./advisingScheduleProcessingService");
const { COMPONENTS: SLOT_COMPONENTS, rowsForGroup, updateGroupSeatCount, releaseEntrySeatCounts } = require("./advisingSlotCapacityService");
const { timeToMinutes, overlaps } = require("../utils/timetable");
const { getCurrentActiveAcademicTerm, getAcademicTermById } = require("./academicTermService");
const { calculateGpa, compareAttempts, isPassingGrade, standingForGpa } = require("./gpaService");
const { verifyAdvisingDeadline, getDeadlineStatus } = require("./deadlineService");
const { notifyCoordinatorsOnExtraHoursRequest } = require("./notificationService");
const { semesterForMajor } = require("./curriculumService");
const { buildCurriculumWarnings, mapOfferingGroup } = require("./courseOfferingService");
const {
  BACHELOR_SEASONS,
  COMPANION_LIMITS,
  bachelorProjectTakenInTerm,
  bachelorCompanionCategory,
  countCompanions,
  companionLimitMessage,
  loadBachelorEligibility,
} = require("./bachelorProjectService");
const {
  getMandatoryCourseCandidates,
  mandatoryCourseOffering,
  buildMandatoryCourseSelection,
  getRequiredMandatoryCourseIds,
  loadCandidateOfferings,
} = require("./mandatoryCourseService");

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

  // Requirements 6 and 122 (E7/E123): a draft returned by the Requirement 82
  // reopen action is shown as Reopened until it is marked ready again.
  if (scheduleStatus === "DRAFT" && schedule?.reopenedAt) {
    return { status: "REOPENED", ...WORKFLOW.REOPENED };
  }

  // Requirement 92: approved extra hours settled by deferral to the next
  // installment; the remaining step is processing the completed schedule.
  const deferredSettlement = extraHoursRequests.find(
    (request) =>
      request.decisionStatus === "APPROVED" &&
      request.settlementStatus === "DEFERRED_TO_NEXT_INSTALLMENT"
  );
  if (deferredSettlement && scheduleStatus !== "DRAFT" && scheduleStatus !== "NOT_STARTED") {
    return { status: "DEFERRED_TO_NEXT_INSTALLMENT", ...WORKFLOW.DEFERRED_TO_NEXT_INSTALLMENT };
  }

  // E60 "settlement decision" and E82: once approved extra hours are paid and
  // nothing is pending, the completed schedule is ready to be processed.
  const paidSettlement = extraHoursRequests.find(
    (request) => request.decisionStatus === "APPROVED" && request.settlementStatus === "PAID"
  );
  if (paidSettlement && scheduleStatus !== "DRAFT" && scheduleStatus !== "NOT_STARTED") {
    return { status: "READY_TO_PROCESS", ...WORKFLOW.READY_TO_PROCESS };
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
  MORE_THAN_TWO_FAILED_COURSES: "More than two failed courses in a season",
  UNATTENDED_COURSES: "Unattended courses",
  UNDECLARED_MAJOR: "Undeclared CS or DMET major",
  TRANSFER_STUDENT: "Transfer from another major or university",
};

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
const withAdvisingSession = (query, session) => (session ? query.session(session) : query);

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
          // Requirement 69: identify the existing request for a Coordinator decision.
          requestId: String(request._id),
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
        schedule: schedule
          ? {
              scheduleId: String(schedule._id),
              scheduleType: schedule.scheduleType,
              status: schedule.status,
              registeredCreditHours: schedule.registeredCreditHours,
            }
          : null,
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

// Requirement 58: the student's latest submitted preferences for the term being
// scheduled, in priority order. Preferences are only advice for the Advisor; they
// never change which courses, groups or hours the scheduling rules allow.
const getLatestPreferences = async (studentObjectId, term) => {
  if (!term) return null;

  // One document per student and term holds the latest submission; sorting
  // keeps the newest one even if older copies were ever stored.
  const [latest] = await SchedulingPreference.find({ student: studentObjectId, academicTerm: term._id })
    .sort({ lastSubmittedAt: -1, lastUpdatedAt: -1, updatedAt: -1 })
    .limit(1)
    .lean();
  if (!latest) return null;

  return {
    submittedAt: latest.lastSubmittedAt || latest.createdAt,
    updatedAt: latest.lastUpdatedAt || latest.updatedAt,
    note: latest.note || "",
    items: latest.preferences
      .map((preference, index) => ({ ...preference, index }))
      .sort((a, b) => a.priority - b.priority || a.index - b.index)
      .map(({ type, value, priority }) => ({ type, value, priority })),
  };
};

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
    // Requirement 50 summary counts, taken from every advising student so they
    // stay the same whatever search or filters are applied.
    summary: {
      assignedToMe: allRows.filter((row) => row.isMyStudent).length,
      waitingOnStep: allRows.filter((row) => row.workflow.blockingStep).length,
      withoutAdvisor: allRows.filter((row) => !row.advisor).length,
    },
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

  const [term, allRecords, removals] = await Promise.all([
    getCurrentActiveAcademicTerm(),
    AcademicRecord.find({ student: student._id })
      .populate("academicTerm", "academicYear season")
      .populate("course", "code name courseType creditHours offeringSeasons")
      .lean(),
    MandatoryCourseRemovalRequest.find({ student: student._id, status: { $in: ["APPROVED", "PENDING"] } })
      .sort({ decidedAt: 1, submittedAt: 1 })
      .lean(),
  ]);
  const records = allRecords.filter((record) => record.status !== "CURRENT");
  // Requirements 61 and 63: each candidate states whether it is required in the
  // current term with the same rule as the course panel and schedule badges.
  const mandatoryCourses = getMandatoryCourseCandidates(allRecords, removals, term);
  const termSelection = term ? buildMandatoryCourseSelection({
    student, term, records: allRecords, removals,
    offerings: await loadCandidateOfferings(term._id, mandatoryCourses.candidates.map((course) => course.courseId)),
    schedule: await Schedule.findOne({ student: student._id, academicTerm: term._id }).lean(),
  }) : [];
  const selectionById = new Map(termSelection.map((course) => [course.courseId, course]));
  // Requirement 61: every failed or unattended course is shown. Only courses
  // offered in this semester can get a removal request (Requirement 64).
  mandatoryCourses.candidates = mandatoryCourses.candidates.filter((course) => selectionById.has(course.courseId)).map((course) => ({
    ...course,
    requiredThisTerm: Boolean(selectionById.get(course.courseId)?.selectable),
    offeredThisTerm: Boolean(selectionById.get(course.courseId)?.offeredThisTerm),
    unavailableReason: selectionById.get(course.courseId)?.unavailableReason ?? "",
  }));
  const [[row], preferences] = await Promise.all([
    buildAdvisingRows([student], term, currentAdvisorId),
    getLatestPreferences(student._id, term),
  ]);

  // GPA and standing come from the transcript, like the academic history page,
  // so the two pages always agree; the stored value is only a fallback.
  const gpa = calculateGpa(
    records
      .filter((record) => record.academicTerm)
      .map((record) => ({
        courseKey: String(record.course?._id || record.course),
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
    // Requirements 58 and 61: shown while the draft schedule for this term is
    // created or updated.
    preferences,
    mandatoryCourses,
    advisingSummary: await buildAdvisingSummary({ student, records: allRecords, row }),
    bachelorProject: await getDraftBachelorProject({ student, term, records: allRecords }),
    labels: {
      advisingReasons: ADVISING_REASONS,
      pendingRequestTypes: PENDING_REQUEST_TYPES,
    },
  };
};

// Requirement 59: the advising reasons, system-calculated credit-hour
// allowance, derived schedule status and bachelor-project eligibility. The
// workflow comes from deriveWorkflow, so no one selects it manually.
const buildAdvisingSummary = async ({ student, records, row }) => {
  const allowance = calculateCreditHourAllowance(student, records);
  const bachelor = await loadBachelorEligibility({ student, records });
  return {
    advisingReasons: (student.advisingReasons || []).map((value) => ({ value, label: ADVISING_REASONS[value] || value })),
    creditHourAllowance: {
      currentSemester: allowance.semester,
      standardHours: allowance.normalHours,
      allowedHours: allowance.hours,
      probation: allowance.probation,
      canReceiveIncrease: allowance.canReceiveIncrease,
    },
    workflow: row.workflow,
    schedule: row.schedule,
    bachelorProject: {
      status: bachelor.status,
      eligible: bachelor.eligible,
      reasons: bachelor.reasons,
      failedCourses: bachelor.failedCourses,
    },
  };
};

// Requirement 59: read-only summary for Advisors, Coordinators and
// Administrators, by GUC student ID.
const getAdvisingStudentSummary = async (studentId, { currentAdvisorId } = {}) => {
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }
  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "fullName email accountStatus").lean();
  if (!student || !student.user) throw httpError(404, `No advising student with ID ${studentId} was found.`);
  const [term, records] = await Promise.all([
    getCurrentActiveAcademicTerm(),
    AcademicRecord.find({ student: student._id })
      .populate("academicTerm", "academicYear season")
      .populate("course", "code name courseType creditHours offeringSeasons").lean(),
  ]);
  const [row] = await buildAdvisingRows([student], term, currentAdvisorId);
  return {
    academicTerm: termSummary(term),
    student: {
      studentId: student.studentId,
      fullName: student.user.fullName,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    ...(await buildAdvisingSummary({ student, records, row })),
  };
};

// Requirement 62: start an empty, open advising draft without requiring
// preferences or changing any existing schedule, course selection or capacity.
const createAdvisingDraft = async (viewer, studentId, academicTermId) => {
  if (!["ADVISOR", "COORDINATOR"].includes(viewer?.role)) {
    throw httpError(403, "Only Advisors and Coordinators can create advising drafts.");
  }
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }
  if (typeof academicTermId !== "string" || !/^[0-9a-fA-F]{24}$/.test(academicTermId)) {
    throw httpError(400, "A valid academic term identifier is required.");
  }

  const staff = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!staff || staff.accountStatus !== "ACTIVE" || staff.role !== viewer.role) {
    throw httpError(403, "An active Advisor or Coordinator account is required.");
  }
  if (viewer.role === "ADVISOR") {
    const advisor = await Advisor.exists({ user: staff._id, advisingSystemStatus: "ACTIVE" });
    if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  }

  // As with the advising directory, active Advisors may work with any advising
  // student, including students assigned to another Advisor or not yet assigned.
  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "accountStatus role")
    .lean();
  if (!student || !student.user || student.user.role !== "STUDENT") {
    throw httpError(404, `No advising student with ID ${studentId} was found.`);
  }
  if (student.enrollmentStatus !== "ACTIVE" || student.user.accountStatus !== "ACTIVE") {
    throw httpError(400, "Cannot create a draft for an inactive student.");
  }

  const term = await getCurrentActiveAcademicTerm();
  if (!term) throw httpError(503, "No active academic term is currently set.");
  if (String(term._id) !== academicTermId.toLowerCase()) {
    throw httpError(409, "The academic term has changed. Reload the student's details before creating a draft.");
  }
  await verifyAdvisingDeadline(term._id);

  const draft = new Schedule({
    student: student._id,
    academicTerm: term._id,
    scheduleType: "ADVISING",
    status: "DRAFT",
    entries: [],
    registeredCreditHours: 0,
    version: 1,
    lastUpdatedBy: staff._id,
  });
  try {
    // save() runs the existing schema validators. The unique student/term index
    // also protects against simultaneous requests from different staff members.
    await draft.save();
  } catch (error) {
    if (error.code === 11000) {
      throw httpError(409, "A schedule already exists for this student and academic term. Open the existing schedule instead.");
    }
    throw error;
  }

  return draft;
};

// Requirement 70: list academically eligible non-mandatory courses from the
// selected term's published offerings. This view never changes a schedule or
// reserves capacity; course selection applies its own scheduling constraints.
// Requirement 71: share the exact eligibility inputs with the add operation,
// so selecting a displayed course still rechecks current server-side data.
const loadAdvisingCourseContext = async (viewer, studentId, academicTermId, session = null) => {
  if (!["ADVISOR", "COORDINATOR"].includes(viewer?.role)) {
    throw httpError(403, "Only Advisors and Coordinators can view eligible advising courses.");
  }
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }
  if (typeof academicTermId !== "string" || !/^[0-9a-fA-F]{24}$/.test(academicTermId)) {
    throw httpError(400, "A valid academic term identifier is required.");
  }

  const staff = await withAdvisingSession(User.findById(viewer.id).select("role accountStatus"), session).lean();
  if (!staff || staff.accountStatus !== "ACTIVE" || staff.role !== viewer.role) {
    throw httpError(403, "An active Advisor or Coordinator account is required.");
  }
  if (viewer.role === "ADVISOR") {
    const advisor = await withAdvisingSession(Advisor.exists({ user: staff._id, advisingSystemStatus: "ACTIVE" }), session);
    if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  }

  // Reuse the advising directory's access scope: active staff may view any
  // advising student, including one assigned to another Advisor.
  const student = await withAdvisingSession(Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "role accountStatus"), session).lean();
  if (!student || student.user?.role !== "STUDENT") {
    throw httpError(404, `No advising student with ID ${studentId} was found.`);
  }
  const term = await getAcademicTermById(academicTermId, session);
  const [records, removals, offerings, schedule] = await Promise.all([
    withAdvisingSession(AcademicRecord.find({ student: student._id })
      .populate("academicTerm", "academicYear season")
      .populate("course", "code name courseType creditHours offeringSeasons"), session).lean(),
    withAdvisingSession(MandatoryCourseRemovalRequest.find({ student: student._id, status: { $in: ["APPROVED", "PENDING"] } })
      .sort({ decidedAt: 1, submittedAt: 1 }), session).lean(),
    withAdvisingSession(CourseOffering.find({ academicTerm: term._id, publicationStatus: "PUBLISHED" })
      .populate("course"), session).lean(),
    withAdvisingSession(Schedule.findOne({ student: student._id, academicTerm: term._id }), session).lean(),
  ]);
  return { staff, student, term, records, removals, offerings, schedule };
};

// Curriculum (MET and DMET sheet): semesters 9 and 10 each have Elective I and
// Elective II, so a term's draft may hold at most two elective courses.
const MAX_ELECTIVES_PER_TERM = 2;
const draftElectiveCount = ({ offerings, schedule }) => {
  const courseTypeByOffering = new Map((offerings || [])
    .filter((offering) => offering.course)
    .map((offering) => [String(offering._id), offering.course.courseType]));
  return (schedule?.entries || [])
    .filter((entry) => courseTypeByOffering.get(String(entry.courseOffering)) === "ELECTIVE").length;
};

const buildEligibleAdvisingCourses = ({ student, term, records, removals, offerings, schedule }) => {
  const electiveLimitReached = draftElectiveCount({ offerings, schedule }) >= MAX_ELECTIVES_PER_TERM;
  const passedRecords = records.filter((record) => record.course && record.status !== "CURRENT" &&
    (record.status === "COMPLETED" || isPassingGrade(record.grade)));
  const completed = new Set(passedRecords.map((record) => String(record.course._id)));
  // A current course or a pass from this term cannot satisfy a prerequisite
  // for the same term. Missing course/term references never count as passes.
  const prerequisitesPassed = new Set(passedRecords.filter((record) => record.academicTerm &&
    compareAttempts({
      academicYear: record.academicTerm.academicYear,
      season: record.academicTerm.season,
      attemptType: record.attemptType || "REGULAR",
    }, { academicYear: term.academicYear, season: term.season, attemptType: "REGULAR" }) < 0)
    .map((record) => String(record.course._id)));
  const mandatoryCourses = getMandatoryCourseCandidates(records, removals, term);
  const mandatory = new Set(mandatoryCourses.candidates.map((course) => course.courseId));
  // Requirements 61 and 70: earlier-semester courses are either passed or
  // failed/unattended (mandatory), so the non-mandatory list follows the
  // student's current semester. A failed course whose mandatory status was
  // waived by an approved removal (Requirements 64 and 69) stays selectable.
  const waivedMandatory = new Set(mandatoryCourses.removedByApproval.map((course) => course.courseId));
  const courses = [];

  for (const offering of offerings) {
    const course = offering.course;
    if (!course || course.faculty !== student.faculty || completed.has(String(course._id)) ||
        mandatory.has(String(course._id))) continue;
    if (course.majors?.length && !course.majors.includes(student.major)) continue;
    if (course.offeringSeasons?.length && !course.offeringSeasons.includes(term.season)) continue;
    // At most two electives per term draft; electives already in it stay eligible.
    if (course.courseType === "ELECTIVE" && electiveLimitReached &&
        !(schedule?.entries || []).some((entry) => String(entry.course) === String(course._id))) continue;
    if (!(course.prerequisites || []).every((prerequisite) => prerequisitesPassed.has(String(prerequisite)))) continue;

    // Requirements 18-20 and 70: the course catalogue semester for the
    // student's major decides which semester a course belongs to; published
    // cohorts must match it. Use the recorded progression; selecting another
    // term does not assume that the student's semester has advanced.
    const curriculumSemester = semesterForMajor(course, student.major);
    const inProgression = (semester) => (waivedMandatory.has(String(course._id))
      ? semester <= student.currentSemester
      : semester === student.currentSemester);
    const cohorts = (offering.eligibleGroups || []).filter((group) =>
      group.major === student.major && inProgression(group.semester) &&
      (!curriculumSemester || group.semester === curriculumSemester));
    if (!cohorts.length || (curriculumSemester && !inProgression(curriculumSemester))) continue;
    // Preserve the offering publication requirements for legacy records that
    // may have been saved without passing the publishing service.
    if (!offering.instructors?.length || !offering.groups?.length) continue;
    if (buildCurriculumWarnings(course, offering.groups, offering.eligibleGroups).length) continue;

    // Requirement 60: only core and humanities courses can accompany the
    // bachelor project, so other courses are not offered for that draft.
    const bachelorCategory = bachelorCompanionCategory(course);
    if (bachelorProjectTakenInTerm(schedule, term) && !bachelorCategory) continue;

    courses.push({
      courseId: String(course._id),
      courseOfferingId: String(offering._id),
      code: course.code,
      name: course.name,
      courseType: course.courseType,
      creditHours: course.creditHours,
      semester: curriculumSemester || Math.min(...cohorts.map((group) => group.semester)),
      ...(bachelorProjectTakenInTerm(schedule, term) ? { bachelorCategory } : {}),
    });
  }

  courses.sort((a, b) => a.code.localeCompare(b.code));
  return {
    studentId: student.studentId,
    currentSemester: student.currentSemester,
    academicTerm: termSummary(term),
    count: courses.length,
    courses,
  };
};

// Requirement 71: expose only the selected draft's identity and selected course
// IDs alongside eligibility. The course list and its eligibility stay unchanged.
const courseSelectionSummary = ({ student, term, schedule }) => {
  let message = "";
  if (!schedule) message = "Create a draft schedule for the selected term before adding courses.";
  else if (schedule.scheduleType !== "ADVISING" || schedule.status !== "DRAFT") {
    message = "Courses can only be added to an open advising draft.";
  } else if (student.enrollmentStatus !== "ACTIVE" || student.user.accountStatus !== "ACTIVE") {
    message = "Courses cannot be added for an inactive student.";
  } else if (student.currentSemester < 3) {
    message = "Advising courses can only be added from semester 3 onward.";
  } else if (!getDeadlineStatus(term).advising.isOpen) {
    message = "Courses can only be added during the advising period for the selected term.";
  }
  return {
    canAddCourses: !message,
    message,
    draft: schedule ? {
      scheduleId: String(schedule._id),
      status: schedule.status,
      version: schedule.version,
      registeredCreditHours: schedule.registeredCreditHours,
      courseIds: schedule.entries.map((entry) => String(entry.course)),
    } : null,
  };
};

// Requirements 59 and 60: eligibility is calculated from the transcript and the
// catalogue's semester 1-6 courses for the student's major.
// An approval is reversed (it no longer reserves the course, its hours or a
// companion place) only when Finance refunded it, or cancelled its deferred
// charge (requirement 102 stores CANCELLED with the deferred charge REMOVED).
// A cancelled or failed gateway attempt also stores CANCELLED/FAILED, but that
// approval still awaits settlement: the student can retry or choose another
// payment option, so it keeps its reservation.
const isReversedRequest = (request) => request?.settlementStatus === "REFUNDED" ||
  (request?.settlementStatus === "CANCELLED" && request?.deferredCharge?.status === "REMOVED");
const NOT_REVERSED_FILTER = {
  $nor: [
    { settlementStatus: "REFUNDED" },
    { settlementStatus: "CANCELLED", "deferredCharge.status": "REMOVED" },
  ],
};

// Extra-hours requests whose hours or approval still depend on the current
// allowance. Adding or removing the project would change that allowance.
const findActiveExtraHoursRequests = ({ student, term }) => ExtraHoursRequest.find({
  student: student._id,
  academicTerm: term._id,
  requestStatus: "OPEN",
  $or: [
    { decisionStatus: "PENDING" },
    { decisionStatus: "APPROVED", ...NOT_REVERSED_FILTER },
  ],
}).select("bachelorProjectCompanion decisionStatus").lean();

const bachelorProjectBlocker = async (context, { removing, season }) => {
  const { schedule, term } = context;
  if (removing) {
    if (!schedule.bachelorProject) return "The draft schedule does not include the bachelor project.";
    if (schedule.bachelorProject.offering) {
      return "Remove the bachelor project offering from the draft before removing the project.";
    }
    if (!bachelorProjectTakenInTerm(schedule, term)) return "";
    if (schedule.entries.length) {
      return "Remove the courses taken with the bachelor project before removing the project.";
    }
  } else {
    if (schedule.bachelorProject) return "The bachelor project is already in the draft schedule.";
    if (season !== term.season) return "";
    if (schedule.entries.length) {
      return "To take the project this term, add it before selecting courses. Remove the draft's courses first; courses taken with the project need approved extra hours.";
    }
  }
  const active = await findActiveExtraHoursRequests(context);
  if (active.length) {
    return removing
      ? "The bachelor project has an extra-hours request that is pending or approved, so it cannot be removed."
      : "Resolve or withdraw the student's open extra-hours request for this term before adding the bachelor project.";
  }
  return "";
};

const NO_SCHEDULE_FOR_PROJECT = "Create a draft schedule for this term before adding the bachelor project.";

// Requirement 60: a bachelor offering shown like a course: the project, its
// supervisor and its weekly meetings, which replace lectures, tutorials and labs.
const toDraftBachelorOffering = (offering, schedule) => ({
  offeringId: String(offering._id),
  projectId: String(offering.bachelorProject._id),
  code: offering.bachelorProject.code,
  title: offering.bachelorProject.title,
  description: offering.bachelorProject.description,
  supervisor: {
    fullName: offering.bachelorProject.supervisor?.fullName || "",
    email: offering.bachelorProject.supervisor?.email || "",
  },
  majors: offering.bachelorProject.majors,
  meetingsPerWeek: offering.meetings.length,
  meetings: offering.meetings.map(({ day, startTime, endTime, location }) => ({ day, startTime, endTime, location: location || "" })),
  inDraft: Boolean(schedule?.bachelorProject?.offering && String(schedule.bachelorProject.offering) === String(offering._id)),
});

const bachelorOfferingSummary = async (offeringId, student) => {
  const offering = await BachelorOffering.findById(offeringId).populate("bachelorProject").lean();
  if (!offering?.bachelorProject) return null;
  return toDraftBachelorOffering(offering, { bachelorProject: { offering: offeringId } });
};

// Requirement 60: published offerings of this term that match the student's
// major and are still free (one student each). Listed only once the project
// is taken in this term; the one already in the draft is always listed.
const listDraftBachelorOfferings = async ({ student, term, schedule }) => {
  if (!bachelorProjectTakenInTerm(schedule, term)) return [];
  const offerings = await BachelorOffering.find({
    academicTerm: term._id,
    publicationStatus: "PUBLISHED",
    $or: [{ assignedStudent: null }, { assignedStudent: student._id }],
  }).populate("bachelorProject").lean();
  return offerings
    .filter((offering) => offering.bachelorProject?.majors?.includes(student.major))
    .map((offering) => toDraftBachelorOffering(offering, schedule))
    .sort((a, b) => a.code.localeCompare(b.code));
};

// Taking the project this term changes the draft's allowance, so it follows
// the course-selection rules: an open draft during the advising period.
const thisTermProjectBlocker = (context, selection) => {
  if (!context.schedule) return NO_SCHEDULE_FOR_PROJECT;
  if (selection.canAddCourses) return "";
  if (context.schedule.scheduleType !== "ADVISING" || context.schedule.status !== "DRAFT") {
    return "Taking the project this term needs an open advising draft.";
  }
  if (!getDeadlineStatus(context.term).advising.isOpen) {
    return "Taking the project this term is only possible during the advising period.";
  }
  return selection.message;
};

// A planned project only records the next term's plan and leaves this term's
// courses, hours and approvals untouched, so Advisors may plan or unplan it
// whatever the schedule's status and outside the advising period.
const plannedProjectBlocker = ({ student, schedule }) => {
  if (!schedule || schedule.scheduleType !== "ADVISING") return NO_SCHEDULE_FOR_PROJECT;
  if (student.enrollmentStatus !== "ACTIVE" || student.user?.accountStatus !== "ACTIVE") {
    return "The bachelor project cannot be planned for an inactive student.";
  }
  return "";
};

const getBachelorProjectSummary = async (context, selectedCourses) => {
  const selection = courseSelectionSummary(context);
  const eligibility = await loadBachelorEligibility(context);
  const selected = context.schedule?.bachelorProject;
  const takenThisTerm = bachelorProjectTakenInTerm(context.schedule, context.term);
  let message = "";
  let canAdd = false;
  let canRemove = false;
  let seasonOptions = [];
  if (selected) {
    message = takenThisTerm
      ? thisTermProjectBlocker(context, selection) || await bachelorProjectBlocker(context, { removing: true })
      : plannedProjectBlocker(context);
    canRemove = !message;
  } else if (!eligibility.eligible) {
    message = "The student is not eligible for the bachelor project.";
  } else if (!context.schedule) {
    message = NO_SCHEDULE_FOR_PROJECT;
  } else {
    seasonOptions = await Promise.all(BACHELOR_SEASONS.map(async (season) => {
      const optionThisTerm = season === context.term.season;
      const blocked = (optionThisTerm ? thisTermProjectBlocker(context, selection) : plannedProjectBlocker(context)) ||
        await bachelorProjectBlocker(context, { removing: false, season });
      return { season, takenThisTerm: optionThisTerm, available: !blocked, message: blocked };
    }));
    canAdd = seasonOptions.some((option) => option.available);
  }
  const counts = countCompanions(selectedCourses);
  return {
    eligible: eligibility.eligible,
    reasons: eligibility.reasons,
    failedCourses: eligibility.failedCourses,
    selected: selected ? {
      season: selected.season,
      addedAt: selected.addedAt,
      takenThisTerm,
      offering: selected.offering ? await bachelorOfferingSummary(selected.offering, context.student) : null,
    } : null,
    termSeason: context.term.season,
    seasonOptions,
    // The draft version protects add and remove from concurrent edits.
    draft: selection.draft ? { version: selection.draft.version, status: selection.draft.status } : null,
    canAdd,
    canRemove,
    message,
    companionLimits: COMPANION_LIMITS,
    companions: { total: counts.total, core: counts.core, humanities: counts.humanities },
  };
};

// Requirement 60: the project state for the advising details page, read from
// the student's schedule in the current term.
const getDraftBachelorProject = async ({ student, term, records }) => {
  if (!term) return null;
  const schedule = await Schedule.findOne({ student: student._id, academicTerm: term._id }).lean();
  const selectedCourses = schedule?.entries?.length
    ? await Course.find({ _id: { $in: schedule.entries.map((entry) => entry.course) } })
      .select("code name courseType").lean()
    : [];
  return {
    academicTerm: termSummary(term),
    ...(await getBachelorProjectSummary({ student, term, records, schedule }, selectedCourses)),
  };
};

const getEligibleAdvisingCourses = async (viewer, studentId, academicTermId) => {
  const context = await loadAdvisingCourseContext(viewer, studentId, academicTermId);
  const result = buildEligibleAdvisingCourses(context);
  const selectedEntries = Array.isArray(context.schedule?.entries) ? context.schedule.entries.filter(Boolean) : [];
  // Requirement 73: legacy malformed arrays must reach the unavailable summary
  // without breaking the existing read-only course/project projections.
  const readContext = { ...context, schedule: context.schedule ? { ...context.schedule, entries: selectedEntries } : null };
  const selectedCourses = selectedEntries.length
    ? await Course.find({ _id: { $in: selectedEntries.map((entry) => entry.course)
      .filter((id) => /^[0-9a-fA-F]{24}$/.test(String(id))) } })
      .select("code name courseType creditHours").lean()
    : [];
  const selectedById = new Map(selectedCourses.map((course) => [String(course._id), course]));
  // Requirements 63 and 72: draft labels use the same term-specific rule as the
  // mandatory list and the removal check, never the stored entry flag.
  const mandatoryCourses = buildMandatoryCourseSelection(readContext);
  const mandatoryCourseIds = new Set(mandatoryCourses.filter((course) => course.selectable).map((course) => course.courseId));
  const [openExtraHoursRequests, approvals] = await Promise.all([
    getOpenExtraHoursRequests(readContext),
    readContext.student.currentSemester >= 3 &&
      !calculateCreditHourAllowance(readContext.student, readContext.records).probation
      ? loadValidatedExtraHoursApprovals(readContext)
      : [],
  ]);
  const creditHourSummary = await getDraftCreditHourSummary(context, selectedCourses, approvals);
  const extraHours = await getExtraHoursEligibility(readContext, openExtraHoursRequests);
  return {
    ...result,
    selectedCourses: selectedEntries.flatMap((entry) => {
      const course = selectedById.get(String(entry.course));
      return course ? [{
        courseId: String(course._id),
        courseOfferingId: String(entry.courseOffering),
        code: course.code,
        name: course.name,
        courseType: course.courseType,
        creditHours: entry.creditHours,
        isMandatory: mandatoryCourseIds.has(String(entry.course)),
      }] : [];
    }),
    mandatoryCourses,
    selection: courseSelectionSummary(readContext),
    creditHourSummary,
    extraHours,
    bachelorProject: await getBachelorProjectSummary(readContext, selectedCourses),
    bachelorOfferings: await listDraftBachelorOfferings(readContext),
    clearDraft: await getClearDraftSummary(readContext),
  };
};

// Requirement 75: show the selected eligible course's published groups and
// their current remaining capacities without reserving a seat.
const getAdvisingCourseSlots = async (viewer, studentId, academicTermId, courseOfferingId) => {
  if (typeof courseOfferingId !== "string" || !/^[0-9a-fA-F]{24}$/.test(courseOfferingId)) {
    throw httpError(400, "A valid course offering identifier is required.");
  }

  const context = await loadAdvisingCourseContext(viewer, studentId, academicTermId);
  const normalizedOfferingId = courseOfferingId.toLowerCase();
  const offering = context.offerings.find((candidate) => String(candidate._id) === normalizedOfferingId);
  if (!offering?.course) {
    throw httpError(404, "No published course offering was found for this student and term.");
  }

  const isEligibleCourse = buildEligibleAdvisingCourses(context).courses.some(
    (course) => course.courseOfferingId === normalizedOfferingId
  );
  const isSelectableMandatoryCourse = buildMandatoryCourseSelection(context).some(
    (course) => course.selectable && course.courseOfferingId === normalizedOfferingId
  );
  const isInDraft = (context.schedule?.entries || []).some(
    (entry) => String(entry.courseOffering) === normalizedOfferingId
  );
  if (!isEligibleCourse && !isSelectableMandatoryCourse && !isInDraft) {
    throw httpError(404, "No eligible course offering was found for this student and term.");
  }

  return {
    academicTerm: termSummary(context.term),
    course: {
      courseId: String(offering.course._id),
      courseOfferingId: String(offering._id),
      code: offering.course.code,
      name: offering.course.name,
      lectureHours: Number(offering.course.lectureHours || 0),
      tutorialHours: Number(offering.course.tutorialHours || 0),
      labHours: Number(offering.course.labHours || 0),
    },
    draftVersion: context.schedule?.version ?? null,
    assignment: (() => {
      const entry = (context.schedule?.entries || []).find((candidate) => String(candidate.courseOffering) === normalizedOfferingId);
      return entry ? {
        lectureGroupNumber: entry.lectureGroupNumber ?? null,
        tutorialGroupNumber: entry.tutorialGroupNumber ?? null,
        labGroupNumber: entry.labGroupNumber ?? null,
      } : null;
    })(),
    groups: (offering.groups || [])
      .map((group) => mapOfferingGroup(group, offering.groups, offering.eligibleGroups))
      .filter((group) => group.major === context.student.major),
  };
};

// Requirement 71: apply the documented standard allowance using the same
// transcript GPA as advising details. Advising course selection starts at
// semester 3; the student schema and other student workflows remain unchanged.
// Requirement 59: 34 hours for semesters 3-4, 30 for 5-6, 28 for 7 and 24
// from 8 onward. Probation (GPA 3.70 or worse) gives 25% fewer hours, rounded
// up, with no increase. No allowance is defined before semester 3.
const normalAllowanceForSemester = (semester) =>
  semester >= 8 ? 24 : semester === 7 ? 28 : semester >= 5 ? 30 : semester >= 3 ? 34 : null;

const calculateCreditHourAllowance = (student, records) => {
  const semester = student.currentSemester;
  const normalHours = normalAllowanceForSemester(semester);
  const gpa = calculateGpa(records.filter((record) => record.status !== "CURRENT" && record.academicTerm)
    .map((record) => ({
      courseKey: String(record.course?._id || record.course),
      grade: record.grade,
      creditHours: record.creditHours,
      academicYear: record.academicTerm.academicYear,
      season: record.academicTerm.season,
      attemptType: record.attemptType,
    })));
  const probation = gpa === null
    ? student.academicStanding === "PROBATION" || standingForGpa(student.gpa) === "PROBATION"
    : standingForGpa(gpa) === "PROBATION";
  return {
    semester,
    normalHours,
    hours: normalHours === null ? null : probation ? Math.ceil(normalHours * 0.75) : normalHours,
    probation,
    canReceiveIncrease: normalHours !== null && !probation,
  };
};

const standardAllowanceForCourseAddition = (student, records) => {
  const { hours, probation } = calculateCreditHourAllowance(student, records);
  if (hours === null) throw httpError(409, "Advising courses can only be added from semester 3 onward.");
  return { hours, probation };
};

// Requirement 60: the bachelor project uses the term's whole standard
// allowance, so every course taken with it is an extra-hours course.
const draftCourseAllowance = (context) => {
  const allowance = standardAllowanceForCourseAddition(context.student, context.records);
  const bachelorProject = bachelorProjectTakenInTerm(context.schedule, context.term);
  return {
    ...allowance,
    standardHours: allowance.hours,
    hours: bachelorProject ? 0 : allowance.hours,
    bachelorProject,
  };
};

// The +3 and graduating-within-one-year limits of requirement 83 do not apply
// to bachelor-project courses; their limit is the four-course mix instead.
const maximumExtraCreditHours = (allowance, graduatingSoon) =>
  allowance.bachelorProject || graduatingSoon ? 34 : Math.min(34, allowance.hours + 3);

const graduatingWithinOneYear = async (studentId, referenceDate = new Date(), session = null) => {
  const cutoff = new Date(referenceDate);
  cutoff.setFullYear(cutoff.getFullYear() + 1);
  const query = GraduationPlan.find({ student: studentId, status: "ACCEPTED" })
    .populate("terms.academicTerm", "termEndDate");
  if (session) query.session(session);
  const plans = await query.lean();

  return plans.some((plan) => {
    if (!plan.terms?.length || plan.terms.some((term) => !term.academicTerm?.termEndDate)) return false;
    const finalTermEnd = plan.terms.reduce((latest, term) =>
      term.academicTerm.termEndDate > latest ? term.academicTerm.termEndDate : latest,
    plan.terms[0].academicTerm.termEndDate);
    return finalTermEnd >= referenceDate && finalTermEnd <= cutoff;
  });
};

const getApprovedExtraHoursCourseIds = async (studentId, academicTermId, session = null) => {
  let query = ExtraHoursRequest.find({
    student: studentId,
    academicTerm: academicTermId,
    requestStatus: "OPEN",
    decisionStatus: "APPROVED",
    ...NOT_REVERSED_FILTER,
  }).select("requestedItems.course");
  if (session) query = query.session(session);
  const requests = await query.lean();
  return new Set(requests.flatMap((request) =>
    (request.requestedItems || []).map((item) => String(item.course).toLowerCase())
  ));
};

const getOpenExtraHoursRequests = (context, session = null) => {
  let query = ExtraHoursRequest.find({
    student: context.student._id,
    academicTerm: context.term._id,
    requestStatus: "OPEN",
    decisionStatus: { $in: ["PENDING", "APPROVED"] },
  }).select("decisionStatus settlementStatus deferredCharge.status requestedItems.course");
  if (session) query = query.session(session);
  return query.lean();
};

// A course may be requested again in a term only when its most recent request
// was rejected by the Coordinator, withdrawn by the Advisor, or reversed
// (refunded to the student, or its deferred charge cancelled under requirement
// 102). Any other state (pending decision, approved awaiting payment, a
// cancelled or failed gateway attempt, deferred, paid) blocks a new request.
const extraHoursRerequestAllowed = (request) => request.requestStatus === "WITHDRAWN" ||
  request.decisionStatus === "REJECTED" || isReversedRequest(request);

const extraHoursRerequestBlockMessage = (request, code) => {
  if (request.decisionStatus === "PENDING") {
    return `${code} already has an extra-hours request awaiting the Coordinator's decision for this term.`;
  }
  switch (request.settlementStatus) {
    case "PAID":
      return `${code} already has a paid extra-hours request for this term.`;
    case "DEFERRED_TO_NEXT_INSTALLMENT":
      return `${code} already has an approved extra-hours request whose fees were added to the next installment.`;
    case "CANCELLED":
      return `${code} already has an approved extra-hours request awaiting payment; the student must settle it (retry or choose another payment option).`;
    case "AWAITING_PAYMENT_CHOICE":
    case "FAILED":
    case "NONE":
      return `${code} already has an approved extra-hours request awaiting payment; the student must settle it (retry or choose another payment option).`;
    default:
      return `${code} already has an extra-hours request for this term that was not rejected, refunded or withdrawn.`;
  }
};

// Map of course id -> reason the course cannot be requested again this term.
const getExtraHoursRerequestBlocks = async (studentId, academicTermId, session = null) => {
  let query = ExtraHoursRequest.find({ student: studentId, academicTerm: academicTermId })
    .select("requestStatus decisionStatus settlementStatus deferredCharge.status requestedItems.course submittedAt createdAt")
    .populate("requestedItems.course", "code")
    .sort({ submittedAt: 1, createdAt: 1, _id: 1 });
  if (session) query = query.session(session);
  const requests = await query.lean();
  const latestByCourse = new Map();
  for (const request of requests) {
    for (const item of request.requestedItems || []) {
      const courseId = String(item.course?._id || item.course).toLowerCase();
      latestByCourse.set(courseId, { request, code: item.course?.code || "This course" });
    }
  }
  const blocks = new Map();
  for (const [courseId, { request, code }] of latestByCourse) {
    if (!extraHoursRerequestAllowed(request)) blocks.set(courseId, extraHoursRerequestBlockMessage(request, code));
  }
  return blocks;
};

// Keep extra-hours requests sequential: no new request is allowed while a
// previous approval is awaiting settlement or while its courses still need
// to be placed into the draft. Reversed approvals no longer reserve hours.
const extraHoursRequestSequenceBlocker = (requests, schedule) => {
  const activeRequests = requests.filter((request) => !isReversedRequest(request));
  if (activeRequests.some((request) => request.decisionStatus === "PENDING")) {
    return "An extra-hours request is already awaiting a Coordinator decision for this term.";
  }
  const approvedRequests = activeRequests.filter((request) => request.decisionStatus === "APPROVED");
  if (approvedRequests.some((request) =>
    !["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"].includes(request.settlementStatus))) {
    return "The student must pay or confirm adding the fees to the next installment before another extra-hours request.";
  }
  const draftCourseIds = new Set((schedule?.entries || []).map((entry) => String(entry.course).toLowerCase()));
  if (approvedRequests.some((request) => (request.requestedItems || []).some((item) =>
    !draftCourseIds.has(String(item.course).toLowerCase())))) {
    return "Add all approved and settled courses to the draft before requesting more extra hours.";
  }
  return "";
};

// Selectable mandatory courses for the term that are not in the draft yet.
const missingMandatoryCourseIds = (context) => new Set(buildMandatoryCourseSelection(context)
  .filter((course) => course.selectable && !course.inDraft).map((course) => course.courseId));

const extraHoursChoices = (context, reservedCourseIds = new Set(), maximumCreditHours = 34) => {
  const selectedIds = new Set((context.schedule?.entries || []).map((entry) => String(entry.course)));
  const allowanceHours = draftCourseAllowance(context).hours;
  const currentCreditHours = Number(context.schedule?.registeredCreditHours || 0);
  const currentExtraHours = Math.max(0, currentCreditHours - allowanceHours);
  // Offer only courses that cannot fit within the standard allowance. Courses
  // that still fit belong in the draft first; this request covers the leftover
  // eligible course (or courses) whose addition crosses the allowance.
  const needsExtraHours = (course) => {
    const resultingCreditHours = currentCreditHours + course.creditHours;
    const extraHours = Math.max(0, resultingCreditHours - allowanceHours) - currentExtraHours;
    return extraHours >= 1 && resultingCreditHours <= maximumCreditHours;
  };
  const currentRecordIds = new Set(context.records
    .filter((record) => record.status === "CURRENT" && record.course)
    .map((record) => String(record.course._id || record.course)));
  const mandatoryCourses = getMandatoryCourseCandidates(context.records, context.removals, context.term);
  const repeatedIds = new Set([
    ...mandatoryCourses.candidates,
    ...mandatoryCourses.removedByApproval,
  ].map((course) => course.courseId));
  const choices = new Map();
  // E64: mandatory courses are selected before other courses. While a
  // selectable mandatory course is missing from the draft, only missing
  // mandatory courses may be requested (this also keeps the bachelor
  // companion places for the mandatory course first).
  const mandatoryPending = missingMandatoryCourseIds(context).size > 0;
  for (const course of mandatoryPending ? [] : buildEligibleAdvisingCourses(context).courses) {
    if (selectedIds.has(course.courseId) || currentRecordIds.has(course.courseId) || reservedCourseIds.has(course.courseId) ||
        !Number.isInteger(course.creditHours) || !needsExtraHours(course) ||
        course.creditHours < 1 || course.creditHours > 8) continue;
    choices.set(course.courseId, {
      courseId: course.courseId,
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      pricingCategory: repeatedIds.has(course.courseId) ? "REPEATED_COURSE" : "NEW_COURSE",
      ...(bachelorProjectTakenInTerm(context.schedule, context.term) ? { bachelorCategory: course.bachelorCategory } : {}),
    });
  }

  for (const course of mandatoryCourses.candidates) {
    const offering = mandatoryCourseOffering(context, course);
    if (!offering || selectedIds.has(course.courseId) || currentRecordIds.has(course.courseId) ||
        reservedCourseIds.has(course.courseId)) continue;
    if (bachelorProjectTakenInTerm(context.schedule, context.term) && !bachelorCompanionCategory(offering.course)) continue;
    if (!Number.isInteger(offering.course.creditHours) || !needsExtraHours(offering.course) || offering.course.creditHours < 1 ||
        offering.course.creditHours > 8) continue;
    choices.set(course.courseId, {
      courseId: course.courseId,
      code: offering.course.code,
      name: offering.course.name,
      creditHours: offering.course.creditHours,
      pricingCategory: "REPEATED_COURSE",
      ...(bachelorProjectTakenInTerm(context.schedule, context.term) ? { bachelorCategory: bachelorCompanionCategory(offering.course) } : {}),
    });
  }
  return [...choices.values()].sort((a, b) => a.code.localeCompare(b.code));
};

const getExtraHoursEligibility = async (context, openRequests) => {
  const selection = courseSelectionSummary(context);
  if (context.student.currentSemester < 3) {
    return { canRequest: false, message: "Extra hours are available from semester 3 onward.", options: [] };
  }
  const allowance = draftCourseAllowance(context);
  if (allowance.probation) {
    return { canRequest: false, message: "Probation students cannot receive extra hours.", options: [] };
  }
  if (!selection.canAddCourses) {
    return { canRequest: false, message: selection.message, options: [] };
  }
  const pendingCoordinatorDecision = openRequests.some((request) => request.decisionStatus === "PENDING");
  const requestSequenceMessage = extraHoursRequestSequenceBlocker(openRequests, context.schedule);
  // Courses whose most recent request blocks a new one are never offered.
  const requestedCourseIds = new Set(
    (await getExtraHoursRerequestBlocks(context.student._id, context.term._id)).keys()
  );
  const courseRequestStatuses = {};
  for (const request of openRequests) {
    if (isReversedRequest(request)) continue;
    const state = request.decisionStatus === "PENDING"
      ? "PENDING_COORDINATOR"
      : ["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"].includes(request.settlementStatus)
        ? "SETTLEMENT_NOT_ACTIVE"
        : "AWAITING_SETTLEMENT";
    for (const item of request.requestedItems || []) {
      const courseId = String(item.course).toLowerCase();
      requestedCourseIds.add(courseId);
      courseRequestStatuses[courseId] = state;
    }
  }
  const graduatingSoon = await graduatingWithinOneYear(context.student._id);
  const maximumCreditHours = maximumExtraCreditHours(allowance, graduatingSoon);
  return {
    canRequest: !requestSequenceMessage,
    ...(requestSequenceMessage ? { message: requestSequenceMessage } : {}),
    standardCreditHourAllowance: allowance.hours,
    currentCreditHours: context.schedule.registeredCreditHours,
    maximumCreditHours,
    graduatingWithinOneYear: graduatingSoon,
    bachelorProject: allowance.bachelorProject,
    companionLimits: allowance.bachelorProject ? COMPANION_LIMITS : null,
    pendingCoordinatorDecision,
    courseRequestStatuses,
    options: requestSequenceMessage ? [] : extraHoursChoices(context, requestedCourseIds, maximumCreditHours),
  };
};

// Requirement 83: persist an itemized extra-hours request for the active term.
const submitExtraHoursRequest = async (viewer, studentId, input) => {
  const { academicTerm, version, items } = input || {};
  if (viewer?.role !== "ADVISOR") throw httpError(403, "Only Advisors can request extra hours.");
  if (!Array.isArray(items) || items.length === 0 || items.length > 20 || !Number.isInteger(version) || version < 1) {
    throw httpError(400, "Select at least one course and provide the current draft version.");
  }

  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm);
  const { student, term, records, schedule, staff } = context;
  const selection = courseSelectionSummary(context);
  if (!selection.canAddCourses) throw httpError(409, selection.message);
  await verifyAdvisingDeadline(term._id);
  if (schedule.version !== version) {
    throw httpError(409, "The draft has changed. Reload the eligible courses before requesting extra hours.");
  }
  if (records.some((record) => !record.course || !record.academicTerm)) {
    throw httpError(409, "The academic history has an invalid course or term reference and must be corrected before requesting extra hours.");
  }

  const allowance = draftCourseAllowance(context);
  if (allowance.probation) throw httpError(409, "Probation students cannot receive extra hours.");
  const graduationWithinOneYear = await graduatingWithinOneYear(student._id);
  const maximumCreditHours = maximumExtraCreditHours(allowance, graduationWithinOneYear);
  const approvedCourseIds = await getApprovedExtraHoursCourseIds(student._id, term._id);
  const rerequestBlocks = await getExtraHoursRerequestBlocks(student._id, term._id);
  const allowedCourses = new Map(extraHoursChoices(context, approvedCourseIds, maximumCreditHours)
    .map((course) => [course.courseId, course]));
  const missingMandatory = missingMandatoryCourseIds(context);
  const seen = new Set();
  const requestItems = [];
  let projectedHours = schedule.registeredCreditHours;
  let previouslyExtra = Math.max(0, projectedHours - allowance.hours);

  // Validate draft totals before using them to calculate the extra-hour allocation.
  const draftCourses = schedule.entries.length
    ? await Course.find({ _id: { $in: schedule.entries.map((entry) => entry.course) } })
      .select("code name courseType creditHours").lean()
    : [];
  const draftCoursesById = new Map(draftCourses.map((course) => [String(course._id), course]));
  const draftIds = new Set();
  let draftHours = 0;
  for (const entry of schedule.entries) {
    const key = String(entry.course);
    const storedCourse = draftCoursesById.get(key);
    if (draftIds.has(key) || !storedCourse || entry.creditHours !== storedCourse.creditHours) {
      throw httpError(409, "The draft contains an invalid course entry and must be corrected before requesting extra hours.");
    }
    draftIds.add(key);
    draftHours += entry.creditHours;
  }
  if (draftHours !== schedule.registeredCreditHours) {
    throw httpError(409, "The draft credit-hour total is inconsistent and must be corrected before requesting extra hours.");
  }

  for (const item of items) {
    if (!item || typeof item.course !== "string" || !/^[0-9a-fA-F]{24}$/.test(item.course) ||
        !Number.isInteger(item.requestedHours) || item.requestedHours < 1 || item.requestedHours > 8) {
      throw httpError(400, "Each requested course must have a valid identifier and requested hours.");
    }
    const key = item.course.toLowerCase();
    const course = allowedCourses.get(key);
    if (rerequestBlocks.has(key)) throw httpError(409, rerequestBlocks.get(key));
    if (missingMandatory.size && !missingMandatory.has(key)) {
      throw httpError(409, "Select all mandatory courses before requesting extra hours for other courses.");
    }
    if (approvedCourseIds.has(key)) {
      throw httpError(409, "A course with an approved extra-hours request cannot be requested again for this term.");
    }
    if (seen.has(key) || !course || draftIds.has(key)) {
      throw httpError(409, "A selected course is duplicated, already in the draft, or no longer eligible for this term.");
    }
    seen.add(key);

    projectedHours += course.creditHours;
    const extraForCourse = Math.max(0, projectedHours - allowance.hours) - previouslyExtra;
    if (extraForCourse < 1 || item.requestedHours !== extraForCourse) {
      throw httpError(409, "Requested hours do not match the extra credit hours needed for the current draft. Reload and review the course selections.");
    }
    previouslyExtra += extraForCourse;
    const pricePerHour = course.pricingCategory === "REPEATED_COURSE" ? 1000 : 800;
    requestItems.push({
      course: key,
      requestedHours: extraForCourse,
      pricingCategory: course.pricingCategory,
      pricePerHour,
      subtotal: extraForCourse * pricePerHour,
    });
  }

  // Requirement 60: the draft's courses, the courses of approved requests that
  // are not yet in the draft and this request together form the project's
  // companion courses, which are limited to two core and two humanities courses.
  if (allowance.bachelorProject) {
    const approved = await ExtraHoursRequest.find({
      student: student._id,
      academicTerm: term._id,
      requestStatus: "OPEN",
      decisionStatus: "APPROVED",
      bachelorProjectCompanion: true,
      ...NOT_REVERSED_FILTER,
    }).select("requestedItems.course").lean();
    const approvedIds = [...new Set(approved
      .flatMap((request) => request.requestedItems.map((item) => String(item.course)))
      .filter((key) => !draftIds.has(key) && !seen.has(key)))];
    const approvedCourses = approvedIds.length
      ? await Course.find({ _id: { $in: approvedIds } }).select("code name courseType").lean()
      : [];
    const message = companionLimitMessage(countCompanions([
      ...draftCourses,
      ...approvedCourses,
      ...requestItems.map((item) => allowedCourses.get(item.course)),
    ]));
    if (message) throw httpError(409, message);
  }

  const totalRequestedHours = requestItems.reduce((total, item) => total + item.requestedHours, 0);
  const resultingCreditHours = projectedHours;
  const totalAllowedCreditHours = Math.max(allowance.hours + totalRequestedHours, resultingCreditHours);
  if (resultingCreditHours <= allowance.hours || totalAllowedCreditHours > maximumCreditHours || resultingCreditHours > 34) {
    throw httpError(409, graduationWithinOneYear || allowance.bachelorProject
      ? "The request would exceed the 34-credit-hour maximum."
      : `The request may add at most three hours above the ${allowance.hours}-hour standard allowance.`);
  }

  const sequenceBlocker = extraHoursRequestSequenceBlocker(
    await getOpenExtraHoursRequests(context), schedule,
  );
  if (sequenceBlocker) throw httpError(409, sequenceBlocker);

  const totalCost = requestItems.reduce((total, item) => total + item.subtotal, 0);
  const requestingAdvisor = await Advisor.findOne({ user: staff._id, advisingSystemStatus: "ACTIVE" })
    .then((advisor) => advisor?._id);
  if (!requestingAdvisor) throw httpError(403, "You are not currently part of the advising system.");
  const requestData = {
    student: student._id,
    requestingAdvisor,
    academicTerm: term._id,
    requestedItems: requestItems,
    totalRequestedHours,
    standardCreditHourAllowance: allowance.hours,
    bachelorProjectCompanion: allowance.bachelorProject,
    totalAllowedCreditHours,
    totalCost,
    eligibilitySnapshot: {
      academicStanding: "GOOD_ACADEMIC_STANDING",
      probationStudent: false,
      graduatingWithinOneYear: graduationWithinOneYear,
      currentCreditHours: schedule.registeredCreditHours,
      resultingCreditHours,
      maximumCreditHours,
      eligible: true,
      reasons: [],
    },
    requestStatus: "OPEN",
    decisionStatus: "PENDING",
    settlementStatus: "NONE",
    submittedAt: new Date(),
  };
  const session = await mongoose.startSession();
  let request;
  try {
    await session.withTransaction(async () => {
      // Requirement 80: serialize pending-request creation with the transition
      // out of Draft. A stale submission cannot appear after review validation.
      const locked = await Schedule.updateOne({ _id: schedule._id, student: student._id, academicTerm: term._id,
        scheduleType: "ADVISING", status: "DRAFT", version },
      { $inc: { __v: 1 } }, { session, timestamps: false, runValidators: true });
      if (locked.matchedCount !== 1) {
        throw httpError(409, "The draft has changed. Reload the eligible courses before requesting extra hours.");
      }
      const requestSequenceBlocker = extraHoursRequestSequenceBlocker(
        await getOpenExtraHoursRequests(context, session), schedule,
      );
      if (requestSequenceBlocker) throw httpError(409, requestSequenceBlocker);
      const rerequestBlocksAtCommit = await getExtraHoursRerequestBlocks(student._id, term._id, session);
      const blockedItem = requestItems.find((item) => rerequestBlocksAtCommit.has(item.course));
      if (blockedItem) throw httpError(409, rerequestBlocksAtCommit.get(blockedItem.course));
      const approvedCourseIdsAtCommit = await getApprovedExtraHoursCourseIds(student._id, term._id, session);
      if (requestItems.some((item) => approvedCourseIdsAtCommit.has(item.course))) {
        throw httpError(409, "A course with an approved extra-hours request cannot be requested again for this term.");
      }
      // Each transaction retry must save a new document rather than reuse a
      // Mongoose instance whose first insertion may have been rolled back.
      request = new ExtraHoursRequest(requestData);
      await request.save({ session });
    });
  } finally {
    await session.endSession();
  }

  // Requirement 120: Notify coordinators when an extra-hours request requires action
  try {
    await notifyCoordinatorsOnExtraHoursRequest({
      studentId: student.studentId,
      studentName: student.user?.fullName,
      requestId: request._id,
    });
  } catch (notifErr) {
    console.error("Failed to notify coordinators on extra-hours request:", notifErr);
  }

  return {
    request: {
      requestId: String(request._id),
      totalRequestedHours,
      totalAllowedCreditHours,
      totalCost,
      decisionStatus: request.decisionStatus,
      bachelorProjectCompanion: request.bachelorProjectCompanion,
      requestedItems: requestItems.map((item) => {
        const course = allowedCourses.get(item.course);
        return { ...item, code: course.code, name: course.name };
      }),
    },
  };
};

// Settled approvals authorize only their itemized courses. Pending decisions,
// unpaid approvals, withdrawals and reversals never increase usable hours.
const activatedExtraHoursByCourse = (requests, allowance) => {
  const hours = new Map();
  if (allowance.probation) return hours;
  for (const request of requests) {
    // A bachelor-project approval is usable only while the draft has the
    // project, and an ordinary approval only while it does not.
    if (Boolean(request.bachelorProjectCompanion) !== Boolean(allowance.bachelorProject)) continue;
    if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" ||
        !["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"].includes(request.settlementStatus) ||
        !request.eligibilitySnapshot?.eligible || request.eligibilitySnapshot.probationStudent ||
        request.standardCreditHourAllowance !== allowance.hours ||
        request.totalAllowedCreditHours > 34 ||
        (!request.bachelorProjectCompanion && !request.eligibilitySnapshot.graduatingWithinOneYear &&
          request.totalAllowedCreditHours > allowance.hours + 3) ||
        request.totalAllowedCreditHours < allowance.hours + request.totalRequestedHours) continue;
    if (request.settlementStatus === "DEFERRED_TO_NEXT_INSTALLMENT" &&
        (!request.deferredCharge?.confirmedAt || !["OUTSTANDING", "SETTLED"].includes(request.deferredCharge.status))) continue;
    const itemHours = request.requestedItems.reduce((total, item) => total + item.requestedHours, 0);
    if (itemHours !== request.totalRequestedHours) continue;
    for (const item of request.requestedItems) {
      const key = String(item.course);
      if (!hours.has(key)) hours.set(key, []);
      hours.get(key).push({ hours: item.requestedHours, totalAllowed: request.totalAllowedCreditHours, requestId: String(request._id) });
    }
  }
  return hours;
};

// Requirement 73: share the same approval relationships with course addition.
// Invalid legacy records cannot activate hours or break a read-only summary.
const loadValidatedExtraHoursApprovals = async ({ student, term, session }) => {
  const requests = await withAdvisingSession(ExtraHoursRequest.find({ student: student._id, academicTerm: term._id,
    requestStatus: "OPEN", decisionStatus: "APPROVED" }), session).lean();
  const approvals = requests.filter((request) =>
    /^[0-9a-fA-F]{24}$/.test(String(request.decidedBy)) &&
    /^[0-9a-fA-F]{24}$/.test(String(request.requestingAdvisor)) &&
    Number.isFinite(request.standardCreditHourAllowance) && request.standardCreditHourAllowance >= 0 &&
    Number.isFinite(request.totalAllowedCreditHours) && request.totalAllowedCreditHours >= 0 &&
    Number.isFinite(request.totalRequestedHours) && request.totalRequestedHours > 0 &&
    Array.isArray(request.requestedItems) && request.requestedItems.length > 0 &&
    new Set(request.requestedItems.map((item) => String(item?.course))).size === request.requestedItems.length &&
    request.requestedItems.every((item) => item && /^[0-9a-fA-F]{24}$/.test(String(item.course)) &&
      Number.isFinite(item.requestedHours) && item.requestedHours > 0 && item.requestedHours <= 8));
  if (!approvals.length) return [];
  const referenceQueries = [
    withAdvisingSession(User.find({ _id: { $in: approvals.map((request) => request.decidedBy).filter(Boolean) }, role: "COORDINATOR" })
      .select("_id"), session).lean(),
    withAdvisingSession(Advisor.find({ _id: { $in: approvals.map((request) => request.requestingAdvisor) } })
      .populate("user", "role"), session).lean(),
    withAdvisingSession(Course.find({ _id: { $in: approvals.flatMap((request) => request.requestedItems.map((item) => item.course)) } })
      .select("_id"), session).lean(),
  ];
  // Requirement 80: MongoDB transaction operations run sequentially on their
  // session; ordinary eligibility and addition reads retain parallel lookups.
  const [coordinators, advisors, courses] = session
    ? [await referenceQueries[0], await referenceQueries[1], await referenceQueries[2]]
    : await Promise.all(referenceQueries);
  const coordinatorIds = new Set(coordinators.map((user) => String(user._id)));
  const advisorIds = new Set(advisors.filter((advisor) => advisor.user?.role === "ADVISOR").map((advisor) => String(advisor._id)));
  const courseIds = new Set(courses.map((course) => String(course._id)));
  return approvals.filter((request) => request.decidedAt && coordinatorIds.has(String(request.decidedBy)) &&
    advisorIds.has(String(request.requestingAdvisor)) && request.requestedItems.every((item) => courseIds.has(String(item.course))));
};

// Requirement 73: totals count course entries only. The bachelor project's
// reservation is separate, and activated grants remain specific to their courses.
const getDraftCreditHourSummary = async (context, courses, preloadedApprovals) => {
  const { student, records, schedule, term, session } = context;
  const standard = calculateCreditHourAllowance(student, records).hours;
  const bachelorProject = bachelorProjectTakenInTerm(schedule, term);
  const summary = {
    available: false,
    selected: null,
    allowed: null,
    extra: null,
    remaining: null,
    standard,
    standardForCourses: standard === null ? null : bachelorProject ? 0 : standard,
    reservedForBachelor: bachelorProject ? standard : 0,
    draftVersion: schedule?.version ?? null,
    activatedExtraHourGrants: [],
    message: "",
  };
  const entries = schedule ? schedule.entries : [];
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  const seen = new Set();
  if (!Array.isArray(entries) || entries.some((entry) => {
    if (!entry || !Number.isFinite(entry.creditHours) || entry.creditHours < 0 ||
        seen.has(String(entry.course)) || !/^[0-9a-fA-F]{24}$/.test(String(entry.courseOffering))) return true;
    seen.add(String(entry.course));
    const course = courseById.get(String(entry.course));
    return !course || course.creditHours !== entry.creditHours;
  })) {
    return { ...summary, message: "Credit hours are unavailable because the schedule contains an invalid course entry." };
  }
  summary.selected = entries.reduce((total, entry) => total + entry.creditHours, 0);
  if (schedule && (schedule.scheduleType !== "ADVISING" || !Number.isSafeInteger(schedule.version) || schedule.version < 1 ||
      !Number.isFinite(schedule.registeredCreditHours) || schedule.registeredCreditHours !== summary.selected)) {
    return { ...summary, message: "Credit hours are unavailable because the stored schedule totals are inconsistent. Reload or correct the schedule." };
  }
  if (entries.length) {
    const offerings = await withAdvisingSession(CourseOffering.find({ _id: { $in: entries.map((entry) => entry.courseOffering) } })
      .select("course academicTerm"), session).lean();
    const offeringById = new Map(offerings.map((offering) => [String(offering._id), offering]));
    if (entries.some((entry) => {
      const offering = offeringById.get(String(entry.courseOffering));
      return !offering || String(offering.course) !== String(entry.course) || String(offering.academicTerm) !== String(term._id);
    })) {
      return { ...summary, message: "Credit hours are unavailable because a selected course offering no longer matches this schedule." };
    }
  }
  if (records.some((record) => !record.course || !record.academicTerm) ||
      (schedule?.bachelorProject && !["WINTER", "SPRING"].includes(schedule.bachelorProject.season))) {
    return { ...summary, message: "Credit hours are unavailable because the academic history or bachelor-project record needs correction." };
  }
  if (standard === null) {
    return { ...summary, message: "An advising credit-hour allowance is defined only from semester 3 onward." };
  }
  const allowance = draftCourseAllowance(context);
  const approvals = allowance.probation ? [] : preloadedApprovals ?? await loadValidatedExtraHoursApprovals(context);
  const grants = activatedExtraHoursByCourse(approvals, allowance);
  let allowed = allowance.hours;
  for (const courseGrants of grants.values()) {
    for (const grant of courseGrants) allowed = Math.max(allowed, grant.totalAllowed);
  }
  return {
    ...summary,
    available: true,
    allowed,
    extra: allowed - allowance.hours,
    remaining: allowed - summary.selected,
    activatedExtraHourGrants: [...grants.entries()].flatMap(([courseId, courseGrants]) =>
      courseGrants.map((grant) => ({ courseId, hours: grant.hours, totalAllowed: grant.totalAllowed }))
    ),
  };
};

// Requirement 80: recheck the draft's academics using the same eligibility,
// mandatory selection and itemized allowance rules as course addition. Slot
// assignment and bachelor-offering validation remain with the review action.
const validateDraftCoursesForReview = async (context) => {
  const { schedule, records, student, session } = context;
  const issues = [];
  const extraHoursRequestIds = new Set();
  const result = (courses = []) => ({ issues, extraHoursRequestIds: [...extraHoursRequestIds], courses });
  const entries = schedule?.entries;
  if (!Array.isArray(entries) || entries.some((entry) => !entry ||
      !/^[0-9a-fA-F]{24}$/.test(String(entry.course)) ||
      !/^[0-9a-fA-F]{24}$/.test(String(entry.courseOffering)))) {
    issues.push({ type: "INVALID_COURSE_ENTRY", message: "The draft contains an invalid course entry and must be corrected before student review." });
    return result();
  }
  if (!Array.isArray(records) || records.some((record) => !record?.course || !record.academicTerm)) {
    issues.push({ type: "INVALID_ACADEMIC_HISTORY", message: "The academic history contains an invalid course or term reference and must be corrected before student review." });
    return result();
  }

  const courses = entries.length
    ? await withAdvisingSession(Course.find({ _id: { $in: entries.map((entry) => entry.course) } }), session).lean()
    : [];
  const standard = calculateCreditHourAllowance(student, records);
  const approvals = standard.hours !== null && !standard.probation
    ? await loadValidatedExtraHoursApprovals(context) : [];
  const creditHours = await getDraftCreditHourSummary(context, courses, approvals);
  if (!creditHours.available) {
    issues.push({ type: "CREDIT_HOURS", message: creditHours.message });
    return result(courses);
  }

  const mandatoryCourses = buildMandatoryCourseSelection(context);
  // Only selectable mandatory repeats offered in this term are required before review.
  for (const course of mandatoryCourses) {
    if (course.selectable && !course.inDraft) {
      issues.push({ type: "MANDATORY_COURSE_MISSING", message: `${course.code}: the mandatory course must be included before student review.` });
    }
  }
  const selectable = new Set([
    ...buildEligibleAdvisingCourses(context).courses,
    ...mandatoryCourses.filter((course) => course.selectable),
  ].map((course) => `${course.courseId}:${course.courseOfferingId}`));
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  for (const entry of entries) {
    if (!selectable.has(`${entry.course}:${entry.courseOffering}`)) {
      const code = courseById.get(String(entry.course))?.code || "A selected course";
      issues.push({ type: "INELIGIBLE_COURSE", message: `${code}: the selected course is no longer eligible for the student in this term.` });
    }
  }

  const allowance = draftCourseAllowance(context);
  if (allowance.bachelorProject) {
    const message = companionLimitMessage(countCompanions(courses));
    if (message) issues.push({ type: "BACHELOR_COMPANION_LIMIT", message });
  }
  const extraHours = activatedExtraHoursByCourse(approvals, allowance);
  let total = 0;
  for (const entry of entries) {
    const before = Math.max(0, total - allowance.hours);
    total += entry.creditHours;
    const needed = Math.max(0, total - allowance.hours) - before;
    const approved = (extraHours.get(String(entry.course)) || [])
      .find((grant) => grant.hours >= needed && grant.totalAllowed >= total);
    if ((needed > 0 && !approved) || total > 34) {
      const code = courseById.get(String(entry.course))?.code || "A selected course";
      issues.push({ type: "EXTRA_HOURS", message: `${code}: the selected credits exceed the allowance or require an activated extra-hours approval for this course.` });
    } else if (needed > 0) {
      extraHoursRequestIds.add(approved.requestId);
    }
  }
  return result(courses);
};

// Requirements 63 and 71: persist one mandatory or other selection after
// rechecking it, the mandatory ordering, the allowance and the draft's current
// version. Mandatory courses use the same allowance, so once they consume it
// any further course needs an activated extra-hours approval.
const addDraftCourse = async (viewer, studentId, input, { mandatory }) => {
  const { academicTerm, courseOffering, version } = input || {};
  if (typeof courseOffering !== "string" || !/^[0-9a-fA-F]{24}$/.test(courseOffering) ||
      !Number.isInteger(version) || version < 1) {
    throw httpError(400, "A valid course offering and draft version are required.");
  }
  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm);
  const { student, term, records, schedule, staff } = context;
  const selection = courseSelectionSummary(context);
  if (!selection.canAddCourses) throw httpError(409, selection.message);
  await verifyAdvisingDeadline(term._id);
  if (records.some((record) => !record.course || !record.academicTerm)) {
    throw httpError(409, "The academic history contains an invalid course or term reference and must be corrected before adding courses.");
  }
  if (schedule.version !== version) throw httpError(409, "The draft has changed. Reload the eligible courses before adding a course.");
  if (!mandatory && !Number.isSafeInteger(version + 1)) {
    throw httpError(409, "The draft version has reached its supported limit and cannot be changed.");
  }
  const mandatoryCourses = buildMandatoryCourseSelection(context);
  const requestedOffering = context.offerings.find((item) => String(item._id) === courseOffering.toLowerCase());
  if (!mandatory && requestedOffering?.course?.courseType === "ELECTIVE" &&
      draftElectiveCount(context) >= MAX_ELECTIVES_PER_TERM) {
    throw httpError(409, `At most ${MAX_ELECTIVES_PER_TERM} electives can be taken in one semester (Elective I and Elective II).`);
  }
  const course = mandatory
    ? mandatoryCourses.find((candidate) => candidate.selectable &&
      candidate.courseOfferingId === courseOffering.toLowerCase())
    : buildEligibleAdvisingCourses(context).courses
      .find((candidate) => candidate.courseOfferingId === courseOffering.toLowerCase());
  if (!course) {
    throw httpError(409, mandatory
      ? "This course is not a mandatory course that can be selected for the student in this term."
      : "This course is no longer eligible for the selected student and term.");
  }
  if (schedule.entries.some((entry) => String(entry.course) === course.courseId)) {
    throw httpError(409, "This course is already in the draft schedule.");
  }
  if (!mandatory && mandatoryCourses.some((candidate) => candidate.selectable && !candidate.inDraft)) {
    throw httpError(409, "Select all mandatory courses before adding non-mandatory courses.");
  }

  let draftCourses = [];
  if (schedule.entries.length) {
    const [storedCourses, storedOfferings] = await Promise.all([
      Course.find({ _id: { $in: schedule.entries.map((entry) => entry.course) } })
        .select("code name courseType creditHours").lean(),
      CourseOffering.find({ _id: { $in: schedule.entries.map((entry) => entry.courseOffering) } })
        .select("course academicTerm").lean(),
    ]);
    const courseById = new Map(storedCourses.map((entry) => [String(entry._id), entry]));
    const offeringById = new Map(storedOfferings.map((entry) => [String(entry._id), entry]));
    draftCourses = storedCourses;
    const seen = new Set();
    for (const entry of schedule.entries) {
      const offering = offeringById.get(String(entry.courseOffering));
      const storedCourse = courseById.get(String(entry.course));
      if (seen.has(String(entry.course)) || !storedCourse || entry.creditHours !== storedCourse.creditHours || !offering ||
          String(offering.course) !== String(entry.course) || String(offering.academicTerm) !== String(term._id) ||
          !Number.isFinite(entry.creditHours) || entry.creditHours < 0) {
        throw httpError(409, "The draft contains an invalid course entry and must be corrected before adding courses.");
      }
      seen.add(String(entry.course));
    }
  }

  const allowance = draftCourseAllowance(context);
  if (allowance.bachelorProject) {
    const message = companionLimitMessage(countCompanions([...draftCourses, course]));
    if (message) throw httpError(409, message);
  }
  const openExtraHoursRequests = await getOpenExtraHoursRequests(context);
  const courseRequest = openExtraHoursRequests.find((request) =>
    (request.requestedItems || []).some((item) => String(item.course).toLowerCase() === course.courseId)
  );
  let approvals = [];
  const resultingHours = schedule.entries.reduce((total, entry) => total + entry.creditHours, course.creditHours);
  if (!allowance.probation && (resultingHours > allowance.hours || courseRequest)) {
    approvals = await loadValidatedExtraHoursApprovals(context);
  }
  const extraHours = activatedExtraHoursByCourse(approvals, allowance);
  if (courseRequest && !extraHours.has(course.courseId)) {
    throw httpError(409, courseRequest.decisionStatus === "PENDING"
      ? "This course's extra-hours request is awaiting Coordinator approval."
      : "This course's extra-hours request must be settled before it can be added to the draft.");
  }
  let total = 0;
  let sourceRequestId = null;
  // Recheck the allocation of existing entries as well as the new course;
  // another course's approval cannot be spent on this addition.
  for (const entry of [...schedule.entries, { course: course.courseId, creditHours: course.creditHours }]) {
    const before = Math.max(0, total - allowance.hours);
    total += entry.creditHours;
    const needed = Math.max(0, total - allowance.hours) - before;
    const approved = (extraHours.get(String(entry.course)) || [])
      .find((grant) => grant.hours >= needed && grant.totalAllowed >= total);
    if ((needed > 0 && !approved) || total > 34) {
      throw httpError(409, "This addition exceeds the student's allowed credit hours or requires an activated extra-hours approval for the course.");
    }
    if (needed > 0 && String(entry.course) === course.courseId) sourceRequestId = approved.requestId;
  }
  const addedThroughExtraHours = total > allowance.hours;
  const entries = [...schedule.entries, {
    course: course.courseId,
    courseOffering: course.courseOfferingId,
    creditHours: course.creditHours,
    isMandatory: mandatory,
    addedThroughExtraHours,
    ...(sourceRequestId ? { extraHoursRequest: sourceRequestId } : {}),
  }];
  // Validate the full proposed document, then use its version as an atomic
  // write condition. Concurrent additions cannot overwrite entries or exceed
  // the allowance based on the same earlier draft.
  await new Schedule({ ...schedule, entries, registeredCreditHours: total, version: version + 1,
    lastUpdatedBy: staff._id }).validate();
  const saveSelection = (session) => Schedule.findOneAndUpdate({
    _id: schedule._id, student: student._id, academicTerm: term._id,
    scheduleType: "ADVISING", status: "DRAFT", version,
  }, { $set: { entries, registeredCreditHours: total, lastUpdatedBy: staff._id }, $inc: { version: 1 } },
  { new: true, runValidators: true, ...(session ? { session } : {}) });
  // Requirements 71 and 76: when the groups are chosen together with the course,
  // the addition and the group assignment (clash, capacity and seat checks of
  // assignAdvisingCourseSlots) commit in one transaction; any failure keeps the
  // course out of the draft.
  const slotInput = {};
  for (const { field } of SLOT_COMPONENTS) {
    if (input[field] != null) slotInput[field] = input[field];
  }
  const withGroups = Object.keys(slotInput).length > 0;
  let updated;
  let slotResult = null;
  if (mandatory || sourceRequestId || withGroups) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (mandatory) {
          // Requirement 69: serialize with removal approvals even when a
          // request was created after the earlier context reads. Locking the
          // student also covers an empty draft with no course to remove yet.
          const locked = await Student.updateOne(
            { _id: student._id, studentType: "ADVISING" },
            { $inc: { __v: 1 } },
            { session, runValidators: true, timestamps: false }
          );
          if (locked.matchedCount !== 1) {
            throw httpError(409, "The advising student has changed. Reload the eligible courses.");
          }
          const removed = await MandatoryCourseRemovalRequest.exists({
            student: student._id, course: course.courseId, status: "APPROVED",
          }).session(session);
          if (removed) {
            throw httpError(409, "This mandatory course has an approved removal. Reload the eligible courses.");
          }
        }
        if (sourceRequestId) {
          // Share a write lock with refunds/cancellations so an approval cannot be
          // revoked between this final check and committing its course addition.
          const approval = await ExtraHoursRequest.findOneAndUpdate({ _id: sourceRequestId,
            requestStatus: "OPEN", decisionStatus: "APPROVED", settlementStatus: { $in: ["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"] },
          }, { $inc: { __v: 1 } }, { session, new: true, runValidators: true });
          if (!approval) throw httpError(409, "The extra-hours approval was revoked. Reload the eligible courses.");
        }
        updated = await saveSelection(session);
        if (!updated) throw httpError(409, "The draft has changed. Reload the eligible courses before adding a course.");
        slotResult = withGroups
          ? await applyCourseSlotAssignment(viewer, studentId, course.courseId,
            { academicTerm, version: updated.version, ...slotInput }, session)
          : null;
      });
    } finally { await session.endSession(); }
  } else updated = await saveSelection();
  if (!updated) throw httpError(409, "The draft has changed. Reload the eligible courses before adding a course.");
  return {
    course: { courseId: course.courseId, code: course.code, name: course.name },
    draft: slotResult?.draft ||
      { ...courseSelectionSummary({ ...context, schedule: updated }).draft, registeredCreditHours: updated.registeredCreditHours },
    ...(slotResult ? { assignment: slotResult.assignment, slotMessage: slotResult.message } : {}),
  };
};

const addEligibleAdvisingCourse = (viewer, studentId, input) =>
  addDraftCourse(viewer, studentId, input, { mandatory: false });
const addMandatoryAdvisingCourse = (viewer, studentId, input) =>
  addDraftCourse(viewer, studentId, input, { mandatory: true });

// Requirements 76 and 77: assign or change a selected course's activity groups.
// Schedule edits and every repeated meeting-row seat update commit together.
const assignAdvisingCourseSlots = async (viewer, studentId, courseId, input = {}) => {
  const { academicTerm, version } = input;
  if (typeof courseId !== "string" || !/^[0-9a-fA-F]{24}$/.test(courseId) ||
      typeof academicTerm !== "string" || !/^[0-9a-fA-F]{24}$/.test(academicTerm) ||
      !Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(version + 1)) {
    throw httpError(400, "A valid course, academic term and draft version are required.");
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await applyCourseSlotAssignment(viewer, studentId, courseId, input, session);
    });
  } finally {
    await session.endSession();
  }
  return result;
};

// Requirements 76 and 77: the slot rules used by assignAdvisingCourseSlots. It
// runs inside the caller's transaction so a course addition and its group
// assignment (Requirement 71 + 76) can commit or roll back together.
const applyCourseSlotAssignment = async (viewer, studentId, courseId, input, session) => {
  const { academicTerm, version } = input;
  let result;
  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm, session);
  const { student, term, schedule, staff } = context;
  const selection = courseSelectionSummary(context);
  if (!schedule || schedule.scheduleType !== "ADVISING") throw httpError(404, "The advising draft was not found.");
  if (!selection.canAddCourses) throw httpError(409, selection.message);
  if (schedule.version !== version) throw httpError(409, "The draft has changed. Reload the eligible courses before changing course slots.");
  const courseKey = courseId.toLowerCase();
  const index = schedule.entries.findIndex((entry) => String(entry.course) === courseKey);
  if (index < 0) throw httpError(404, "This course is not in the draft schedule.");
  const currentEntry = schedule.entries[index];
  const offering = context.offerings.find((candidate) => String(candidate._id) === String(currentEntry.courseOffering));
  if (!offering?.course || String(offering.course._id) !== courseKey ||
      String(offering.academicTerm) !== String(term._id) || offering.publicationStatus !== "PUBLISHED") {
    throw httpError(409, "The selected course offering is no longer published for this academic term.");
  }
  const warnings = buildCurriculumWarnings(offering.course, offering.groups, offering.eligibleGroups);
  if (warnings.length) throw httpError(409, `${offering.course.code} has an inconsistent offering. ${warnings.join(" ")}`);

  const nextEntry = { ...currentEntry };
  for (const { field } of SLOT_COMPONENTS) {
    if (!Object.hasOwn(input, field)) continue;
    nextEntry[field] = input[field] == null ? undefined : Number(input[field]);
  }
  const rowsByType = new Map();
  for (const component of SLOT_COMPONENTS) {
    const hours = Number(offering.course[`${component.type.toLowerCase()}Hours`] || 0);
    const number = nextEntry[component.field];
    if (!(hours > 0)) {
      if (number != null) throw httpError(400, `${offering.course.code} has no ${component.type.toLowerCase()} hours, so that group must be empty.`);
      rowsByType.set(component.type, []);
      continue;
    }
    if (!Number.isInteger(Number(number)) || Number(number) < 1 || Number(number) > 999) {
      throw httpError(400, `${offering.course.code} requires a valid ${component.type.toLowerCase()} group.`);
    }
    const rows = rowsForGroup(offering, student.major, component.type, number);
    const expectedRows = Math.ceil(hours / 2);
    if (!rows.length || rows.length < expectedRows) {
      throw httpError(409, `${offering.course.code} ${component.type.toLowerCase()} group ${number} does not contain all required meetings.`);
    }
    rowsByType.set(component.type, rows);
  }
  const candidateMeetings = [...rowsByType.values()].flat();
  for (let first = 0; first < candidateMeetings.length; first += 1) {
    const left = candidateMeetings[first];
    const leftStart = timeToMinutes(left.startTime);
    const leftEnd = timeToMinutes(left.endTime);
    if (leftStart === null || leftEnd === null) throw httpError(409, `${offering.course.code} has a selected slot with invalid times.`);
    for (const right of candidateMeetings.slice(first + 1)) {
      if (String(left._id) === String(right._id) || String(left.day).toUpperCase() !== String(right.day).toUpperCase()) continue;
      const rightStart = timeToMinutes(right.startTime);
      const rightEnd = timeToMinutes(right.endTime);
      if (rightStart === null || rightEnd === null) throw httpError(409, `${offering.course.code} has a selected slot with invalid times.`);
      if (overlaps({ start: leftStart, end: leftEnd }, { start: rightStart, end: rightEnd })) {
        throw httpError(409, `${offering.course.code} selected groups overlap on ${left.day}.`);
      }
    }
  }

  const entries = schedule.entries.map((entry, entryIndex) => entryIndex === index ? nextEntry : entry);
  const proposedSchedule = { ...schedule, entries };
  const scheduleForClashCheck = proposedSchedule.bachelorProject?.offering &&
      !bachelorProjectTakenInTerm(proposedSchedule, term)
    ? { ...proposedSchedule, bachelorProject: { ...proposedSchedule.bachelorProject, offering: undefined } }
    : proposedSchedule;
  const clashes = (await findValidationIssues(scheduleForClashCheck, student, session))
    .filter((issue) => issue.type === "CLASH");
  if (clashes.length) throw httpError(409, clashes.map((issue) => issue.message).join(" "));

  for (const component of SLOT_COMPONENTS) {
    const before = currentEntry[component.field] == null ? null : Number(currentEntry[component.field]);
    const after = nextEntry[component.field] == null ? null : Number(nextEntry[component.field]);
    if (before === after || after === null) continue;
    for (const row of rowsByType.get(component.type) || []) {
      const reserved = await updateGroupSeatCount({ offeringId: offering._id, row, session, delta: 1 });
      if (!reserved) throw httpError(409, `The selected ${component.type.toLowerCase()} group is now full. Reload the available slots and try another group.`);
    }
  }
  for (const component of SLOT_COMPONENTS) {
    const before = currentEntry[component.field] == null ? null : Number(currentEntry[component.field]);
    const after = nextEntry[component.field] == null ? null : Number(nextEntry[component.field]);
    if (before === null || before === after) continue;
    for (const row of rowsForGroup(offering, student.major, component.type, before)) {
      await updateGroupSeatCount({ offeringId: offering._id, row, session, delta: -1 });
    }
  }

  await new Schedule({ ...schedule, entries, version: version + 1, lastUpdatedBy: staff._id }).validate();
  const updated = await Schedule.findOneAndUpdate({
    _id: schedule._id, student: student._id, academicTerm: term._id,
    scheduleType: "ADVISING", status: "DRAFT", version,
  }, {
    $set: { entries, lastUpdatedBy: staff._id },
    $inc: { version: 1 },
  }, { new: true, runValidators: true, session });
  if (!updated) throw httpError(409, "The draft has changed. Reload the eligible courses before changing course slots.");
  result = {
    course: { courseId: courseKey, code: offering.course.code, name: offering.course.name },
    assignment: {
      lectureGroupNumber: updated.entries[index].lectureGroupNumber ?? null,
      tutorialGroupNumber: updated.entries[index].tutorialGroupNumber ?? null,
      labGroupNumber: updated.entries[index].labGroupNumber ?? null,
    },
    draft: { ...courseSelectionSummary({ ...context, schedule: updated }).draft, registeredCreditHours: updated.registeredCreditHours },
    message: SLOT_COMPONENTS.some(({ field }) => currentEntry[field] != null)
      ? "Course slot assignment updated successfully."
      : "Course slots assigned successfully.",
  };
  return result;
};

// Requirement 78: remove one assigned activity group from an open advising draft.
// The draft version and all repeated meeting-row capacity releases commit together.
const removeAdvisingCourseSlot = async (viewer, studentId, courseId, componentType, input = {}) => {
  const { academicTerm, version } = input || {};
  const component = SLOT_COMPONENTS.find((item) => item.type === componentType);
  if (!component || typeof courseId !== "string" || !/^[0-9a-fA-F]{24}$/.test(courseId) ||
      typeof academicTerm !== "string" || !/^[0-9a-fA-F]{24}$/.test(academicTerm) ||
      !Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(version + 1)) {
    throw httpError(400, "A valid course, slot type, academic term and draft version are required.");
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm, session);
      const { student, term, schedule, staff } = context;
      if (!schedule || schedule.scheduleType !== "ADVISING") throw httpError(404, "The advising draft was not found.");
      const selection = courseSelectionSummary(context);
      if (!selection.canAddCourses) throw httpError(409, selection.message);
      if (schedule.version !== version) {
        throw httpError(409, "The draft has changed. Reload the eligible courses before removing a slot.");
      }

      const courseKey = courseId.toLowerCase();
      const index = schedule.entries.findIndex((entry) => String(entry.course) === courseKey);
      if (index < 0) throw httpError(404, "This course is not in the draft schedule.");
      const currentEntry = schedule.entries[index];
      const groupNumber = currentEntry[component.field];
      if (groupNumber == null) {
        throw httpError(409, `No ${component.type.toLowerCase()} slot is assigned to this course.`);
      }

      const entries = schedule.entries.map((entry, entryIndex) => entryIndex === index
        ? { ...entry, [component.field]: undefined }
        : entry);
      await new Schedule({
        ...schedule,
        entries,
        version: version + 1,
        lastUpdatedBy: staff._id,
      }).validate();

      const updated = await Schedule.findOneAndUpdate({
        _id: schedule._id,
        student: student._id,
        academicTerm: term._id,
        scheduleType: "ADVISING",
        status: "DRAFT",
        version,
      }, {
        $set: { entries, lastUpdatedBy: staff._id },
        $inc: { version: 1 },
      }, { new: true, runValidators: true, session });
      if (!updated) {
        throw httpError(409, "The draft has changed. Reload the eligible courses before removing a slot.");
      }

      await releaseEntrySeatCounts({
        entries: [{ courseOffering: currentEntry.courseOffering, [component.field]: groupNumber }],
        major: student.major,
        session,
      });
      const course = await withAdvisingSession(Course.findById(currentEntry.course).select("code name"), session).lean();
      if (!course) throw httpError(409, "The selected course no longer exists and must be corrected.");

      result = {
        message: `${component.type.charAt(0)}${component.type.slice(1).toLowerCase()} slot removed successfully.`,
        course: { courseId: courseKey, code: course.code, name: course.name },
        removedSlot: { componentType: component.type, groupNumber: Number(groupNumber) },
        draft: {
          ...courseSelectionSummary({ ...context, schedule: updated }).draft,
          registeredCreditHours: updated.registeredCreditHours,
        },
      };
    });
  } finally {
    await session.endSession();
  }
  return result;
};

// Requirement 72: remove only a selected non-mandatory course from an open
// advising draft, then recalculate hours and advance its optimistic version.
const removeAdvisingDraftCourse = async (viewer, studentId, input) => {
  const { academicTerm, courseId, version } = input || {};
  if (typeof courseId !== "string" || !/^[0-9a-fA-F]{24}$/.test(courseId) ||
      !Number.isInteger(version) || version < 1) {
    throw httpError(400, "A valid course and draft version are required.");
  }

  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm);
  const { student, term, schedule, staff } = context;
  const selection = courseSelectionSummary(context);
  if (!selection.canAddCourses) throw httpError(409, selection.message);
  await verifyAdvisingDeadline(term._id);
  if (schedule.version !== version) {
    throw httpError(409, "The draft has changed. Reload the eligible courses before removing a course.");
  }

  const entry = schedule.entries.find((candidate) => String(candidate.course) === courseId.toLowerCase());
  if (!entry) throw httpError(404, "This course is not in the draft schedule.");
  // Requirement 72: use the same term-specific classification as the mandatory
  // list and draft labels. A stale stored isMandatory flag does not block removal.
  if (getRequiredMandatoryCourseIds(context).has(courseId.toLowerCase())) {
    throw httpError(409, "Mandatory courses cannot be removed from the draft here.");
  }

  const [storedCourses, storedOfferings] = await Promise.all([
    Course.find({ _id: { $in: schedule.entries.map((item) => item.course) } }).select("code name creditHours").lean(),
    CourseOffering.find({ _id: { $in: schedule.entries.map((item) => item.courseOffering) } })
      .select("course academicTerm").lean(),
  ]);
  const courseById = new Map(storedCourses.map((item) => [String(item._id), item]));
  const offeringById = new Map(storedOfferings.map((item) => [String(item._id), item]));
  const seen = new Set();
  let registeredCreditHours = 0;
  for (const current of schedule.entries) {
    const currentCourseId = String(current.course);
    const offering = offeringById.get(String(current.courseOffering));
    const course = courseById.get(currentCourseId);
    if (seen.has(currentCourseId) || !course || current.creditHours !== course.creditHours || !offering ||
        String(offering.course) !== currentCourseId || String(offering.academicTerm) !== String(term._id) ||
        !Number.isFinite(current.creditHours) || current.creditHours < 0) {
      throw httpError(409, "The draft contains an invalid course entry and must be corrected before removing courses.");
    }
    seen.add(currentCourseId);
    if (currentCourseId !== courseId.toLowerCase()) registeredCreditHours += current.creditHours;
  }

  const entries = schedule.entries.filter((current) => String(current.course) !== courseId.toLowerCase());
  await new Schedule({
    ...schedule,
    entries,
    registeredCreditHours,
    version: version + 1,
    lastUpdatedBy: staff._id,
  }).validate();
  let updated;
  const hasAssignedGroups = SLOT_COMPONENTS.some(({ field }) => entry[field] != null);
  if (hasAssignedGroups) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        updated = await Schedule.findOneAndUpdate({
          _id: schedule._id,
          student: student._id,
          academicTerm: term._id,
          scheduleType: "ADVISING",
          status: "DRAFT",
          version,
        }, {
          $set: { entries, registeredCreditHours, lastUpdatedBy: staff._id },
          $inc: { version: 1 },
        }, { new: true, runValidators: true, session });
        if (!updated) throw httpError(409, "The draft has changed. Reload the eligible courses before removing a course.");
        await releaseEntrySeatCounts({ entries: [entry], major: student.major, session });
      });
    } finally {
      await session.endSession();
    }
  } else {
    updated = await Schedule.findOneAndUpdate({
      _id: schedule._id,
      student: student._id,
      academicTerm: term._id,
      scheduleType: "ADVISING",
      status: "DRAFT",
      version,
    }, {
      $set: { entries, registeredCreditHours, lastUpdatedBy: staff._id },
      $inc: { version: 1 },
    }, { new: true, runValidators: true });
    if (!updated) throw httpError(409, "The draft has changed. Reload the eligible courses before removing a course.");
  }
  const removedCourse = courseById.get(courseId.toLowerCase());
  return {
    course: {
      courseId: String(entry.course),
      code: removedCourse.code,
      name: removedCourse.name,
    },
    draft: {
      ...courseSelectionSummary({ ...context, schedule: updated }).draft,
      registeredCreditHours: updated.registeredCreditHours,
    },
  };
};

// Requirement 60: add or remove the bachelor project. Choosing the draft
// term's season takes the project this term, which needs an open, empty draft
// during the advising period. The other season plans (or unplans) it for the
// next term of that season, which an Advisor may do on any advising schedule.
const changeBachelorProject = async (viewer, studentId, input, { removing }) => {
  const { academicTerm, season, version } = input || {};
  if (!Number.isInteger(version) || version < 1 || (!removing && !BACHELOR_SEASONS.includes(season))) {
    throw httpError(400, removing
      ? "The current draft version is required."
      : "Select Winter or Spring and provide the current draft version.");
  }
  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm);
  const { student, term, records, schedule, staff } = context;
  if (!schedule) throw httpError(409, NO_SCHEDULE_FOR_PROJECT);
  const takenThisTerm = removing ? bachelorProjectTakenInTerm(schedule, term) : season === term.season;
  if (takenThisTerm) {
    const blocked = thisTermProjectBlocker(context, courseSelectionSummary(context));
    if (blocked) throw httpError(409, blocked);
    await verifyAdvisingDeadline(term._id);
    if (schedule.version !== version) {
      throw httpError(409, "The draft has changed. Reload the draft before changing the bachelor project.");
    }
  } else {
    const blocked = plannedProjectBlocker(context);
    if (blocked) throw httpError(409, blocked);
  }
  if (records.some((record) => !record.course || !record.academicTerm)) {
    throw httpError(409, "The academic history has an invalid course or term reference and must be corrected first.");
  }
  if (!removing) {
    const eligibility = await loadBachelorEligibility(context);
    if (!eligibility.eligible) {
      throw httpError(409, `The student is not eligible for the bachelor project. ${eligibility.reasons.join(" ")}`);
    }
  }
  const blocker = await bachelorProjectBlocker(context, { removing, season });
  if (blocker) throw httpError(409, blocker);

  const bachelorProject = removing ? undefined : { season, addedBy: staff._id, addedAt: new Date() };
  await new Schedule({ ...schedule, bachelorProject, version: takenThisTerm ? version + 1 : schedule.version,
    lastUpdatedBy: staff._id }).validate();
  // A project taken this term is a draft edit guarded by the draft version. A
  // planned project does not change the schedule itself, so its version stays;
  // the existence (and season) conditions stop concurrent plan changes.
  const updated = await Schedule.findOneAndUpdate({
    _id: schedule._id,
    student: student._id,
    academicTerm: term._id,
    scheduleType: "ADVISING",
    bachelorProject: { $exists: removing },
    ...(takenThisTerm
      ? { status: "DRAFT", version, entries: { $size: 0 } }
      : removing ? { "bachelorProject.season": schedule.bachelorProject.season } : {}),
  }, {
    ...(removing ? { $unset: { bachelorProject: 1 } } : {}),
    $set: { ...(removing ? {} : { bachelorProject }), lastUpdatedBy: staff._id },
    ...(takenThisTerm ? { $inc: { version: 1 } } : {}),
  }, { new: true, runValidators: true });
  if (!updated) throw httpError(409, "The draft has changed. Reload the draft before changing the bachelor project.");

  return {
    bachelorProject: updated.bachelorProject ? {
      season: updated.bachelorProject.season,
      addedAt: updated.bachelorProject.addedAt,
      takenThisTerm: bachelorProjectTakenInTerm(updated, term),
    } : null,
    // Whether this change concerned this term (add/remove) or a plan (plan/unplan).
    changedThisTerm: takenThisTerm,
    season: removing ? schedule.bachelorProject.season : season,
    draft: { ...courseSelectionSummary({ ...context, schedule: updated }).draft, registeredCreditHours: updated.registeredCreditHours },
  };
};

// Requirement 60: add a bachelor offering to the draft like a course. The
// offering's single seat and the draft are updated in one transaction, so the
// same project cannot be given to two students.
const addBachelorOfferingToDraft = async (viewer, studentId, input) => {
  const { academicTerm, bachelorOffering, version } = input || {};
  if (typeof bachelorOffering !== "string" || !/^[0-9a-fA-F]{24}$/.test(bachelorOffering) ||
      !Number.isInteger(version) || version < 1) {
    throw httpError(400, "A valid bachelor offering and draft version are required.");
  }
  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm);
  const { student, term, schedule, staff } = context;
  const selection = courseSelectionSummary(context);
  if (!selection.canAddCourses) throw httpError(409, selection.message);
  await verifyAdvisingDeadline(term._id);
  if (schedule.version !== version) throw httpError(409, "The draft has changed. Reload the draft before adding the project.");
  if (!bachelorProjectTakenInTerm(schedule, term)) {
    throw httpError(409, `Add the bachelor project to this ${titleCase(term.season)} term before choosing a project offering.`);
  }
  if (schedule.bachelorProject.offering) throw httpError(409, "A bachelor project offering is already in the draft schedule.");
  const eligibility = await loadBachelorEligibility(context);
  if (!eligibility.eligible) {
    throw httpError(409, `The student is not eligible for the bachelor project. ${eligibility.reasons.join(" ")}`);
  }
  const offering = await BachelorOffering.findById(bachelorOffering).populate("bachelorProject").lean();
  if (!offering || !offering.bachelorProject) throw httpError(404, "Bachelor offering not found.");
  if (String(offering.academicTerm) !== String(term._id) || offering.publicationStatus !== "PUBLISHED") {
    throw httpError(409, "This bachelor offering is not published for the selected term.");
  }
  if (!offering.bachelorProject.majors.includes(student.major)) {
    throw httpError(409, `This project is not offered to ${student.major} students.`);
  }
  if (offering.assignedStudent) throw httpError(409, "This bachelor project is already taken by another student.");

  const now = new Date();
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const seat = await BachelorOffering.findOneAndUpdate(
        { _id: offering._id, academicTerm: term._id, publicationStatus: "PUBLISHED", assignedStudent: null },
        { $set: { assignedStudent: student._id, assignedAt: now } },
        { new: true, runValidators: true, session }
      );
      if (!seat) throw httpError(409, "This bachelor project was just taken by another student.");
      updated = await Schedule.findOneAndUpdate({
        _id: schedule._id, student: student._id, academicTerm: term._id, scheduleType: "ADVISING",
        status: "DRAFT", version, "bachelorProject.season": term.season, "bachelorProject.offering": { $exists: false },
      }, {
        $set: {
          "bachelorProject.offering": offering._id,
          "bachelorProject.offeringAddedBy": staff._id,
          "bachelorProject.offeringAddedAt": now,
          lastUpdatedBy: staff._id,
        },
        $inc: { version: 1 },
      }, { new: true, runValidators: true, session });
      if (!updated) throw httpError(409, "The draft has changed. Reload the draft before adding the project.");
    });
  } finally {
    await session.endSession();
  }
  return {
    offering: toDraftBachelorOffering(offering, updated),
    draft: { ...courseSelectionSummary({ ...context, schedule: updated }).draft, registeredCreditHours: updated.registeredCreditHours },
  };
};

// Requirement 60: remove the bachelor offering from the draft and free its seat.
const removeBachelorOfferingFromDraft = async (viewer, studentId, input) => {
  const { academicTerm, version } = input || {};
  if (!Number.isInteger(version) || version < 1) throw httpError(400, "The current draft version is required.");
  const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm);
  const { student, term, schedule, staff } = context;
  const selection = courseSelectionSummary(context);
  if (!selection.canAddCourses) throw httpError(409, selection.message);
  await verifyAdvisingDeadline(term._id);
  if (schedule.version !== version) throw httpError(409, "The draft has changed. Reload the draft before removing the project.");
  const offeringId = schedule.bachelorProject?.offering;
  if (!offeringId) throw httpError(404, "The draft schedule has no bachelor project offering.");

  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      updated = await Schedule.findOneAndUpdate({
        _id: schedule._id, student: student._id, academicTerm: term._id, scheduleType: "ADVISING",
        status: "DRAFT", version, "bachelorProject.offering": offeringId,
      }, {
        $unset: {
          "bachelorProject.offering": 1,
          "bachelorProject.offeringAddedBy": 1,
          "bachelorProject.offeringAddedAt": 1,
        },
        $set: { lastUpdatedBy: staff._id },
        $inc: { version: 1 },
      }, { new: true, runValidators: true, session });
      if (!updated) throw httpError(409, "The draft has changed. Reload the draft before removing the project.");
      await BachelorOffering.updateOne(
        { _id: offeringId, assignedStudent: student._id },
        { $set: { assignedStudent: null }, $unset: { assignedAt: 1 } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
  return {
    offeringId: String(offeringId),
    draft: { ...courseSelectionSummary({ ...context, schedule: updated }).draft, registeredCreditHours: updated.registeredCreditHours },
  };
};

// Clearing the draft lets staff start the term's selection again, for example
// to take the bachelor project (which needs an empty draft). Like the other
// draft edits it needs an open draft during the advising period. A project
// taken this term is removed with the courses, so the remove-project rule for
// pending or approved extra-hours requests applies; those requests are kept.
const clearDraftBlocker = async (context, session = null) => {
  const { schedule, term } = context;
  if (!schedule || schedule.scheduleType !== "ADVISING") return "There is no advising draft for this term to clear.";
  if (schedule.status !== "DRAFT") return "Only an open draft can be cleared.";
  const selection = courseSelectionSummary(context);
  if (!selection.canAddCourses) {
    return getDeadlineStatus(term).advising.isOpen
      ? selection.message
      : "The draft can only be cleared during the advising period for this term.";
  }
  const takenThisTerm = bachelorProjectTakenInTerm(schedule, term);
  if (!(schedule.entries || []).length && !takenThisTerm && !schedule.bachelorProject?.offering) {
    return "The draft is already empty.";
  }
  if (takenThisTerm && (await withAdvisingSession(findActiveExtraHoursRequests(context), session)).length) {
    return "The bachelor project has an extra-hours request that is pending or approved, so the draft cannot be cleared.";
  }
  return "";
};

const getClearDraftSummary = async (context) => {
  const message = await clearDraftBlocker(context);
  return { allowed: !message, message };
};

// Remove every course entry (mandatory or not), release each assigned group
// seat once, and remove this term's bachelor project and its offering seat, in
// one transaction guarded by the draft version. A project planned for the next
// term is kept: it does not change this term's courses or hours.
const clearAdvisingDraft = async (viewer, studentId, input) => {
  const { academicTerm, version } = input || {};
  if (typeof academicTerm !== "string" || !/^[0-9a-fA-F]{24}$/.test(academicTerm) ||
      !Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(version + 1)) {
    throw httpError(400, "A valid academic term and draft version are required.");
  }
  const stale = "The draft has changed. Reload the draft before clearing it.";
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const context = await loadAdvisingCourseContext(viewer, studentId, academicTerm, session);
      const { student, term, schedule, staff } = context;
      if (!schedule || schedule.scheduleType !== "ADVISING") throw httpError(404, "There is no advising draft for this term to clear.");
      if (schedule.status !== "DRAFT") throw httpError(409, "Only an open draft can be cleared.");
      await verifyAdvisingDeadline(term._id);
      if (schedule.version !== version) throw httpError(409, stale);
      const blocked = await clearDraftBlocker(context, session);
      if (blocked) throw httpError(409, blocked);

      const takenThisTerm = bachelorProjectTakenInTerm(schedule, term);
      const offeringId = schedule.bachelorProject?.offering || null;
      const keptProject = takenThisTerm || !schedule.bachelorProject ? undefined : (({ season, addedBy, addedAt }) =>
        ({ season, addedBy, addedAt }))(schedule.bachelorProject);
      await new Schedule({
        ...schedule,
        entries: [],
        registeredCreditHours: 0,
        bachelorProject: keptProject,
        version: version + 1,
        lastUpdatedBy: staff._id,
      }).validate();

      const unset = takenThisTerm
        ? { bachelorProject: 1 }
        : offeringId
          ? { "bachelorProject.offering": 1, "bachelorProject.offeringAddedBy": 1, "bachelorProject.offeringAddedAt": 1 }
          : null;
      const updated = await Schedule.findOneAndUpdate({
        _id: schedule._id,
        student: student._id,
        academicTerm: term._id,
        scheduleType: "ADVISING",
        status: "DRAFT",
        version,
      }, {
        $set: { entries: [], registeredCreditHours: 0, lastUpdatedBy: staff._id },
        ...(unset ? { $unset: unset } : {}),
        $inc: { version: 1 },
      }, { new: true, runValidators: true, session });
      if (!updated) throw httpError(409, stale);

      // The schedule update above succeeded on this exact version, so each
      // seat is released once, together with the edit or not at all.
      await releaseEntrySeatCounts({ entries: schedule.entries || [], major: student.major, session });
      if (offeringId) {
        await BachelorOffering.updateOne(
          { _id: offeringId, assignedStudent: student._id },
          { $set: { assignedStudent: null }, $unset: { assignedAt: 1 } },
          { session }
        );
      }

      result = {
        removedCourseCount: (schedule.entries || []).length,
        removedBachelorProject: takenThisTerm,
        removedBachelorOffering: Boolean(offeringId),
        draft: {
          ...courseSelectionSummary({ ...context, schedule: updated }).draft,
          registeredCreditHours: updated.registeredCreditHours,
        },
      };
    });
  } finally {
    await session.endSession();
  }
  return result;
};

const addBachelorProject = (viewer, studentId, input) =>
  changeBachelorProject(viewer, studentId, input, { removing: false });
const removeBachelorProject = (viewer, studentId, input) =>
  changeBachelorProject(viewer, studentId, input, { removing: true });

// Keep the existing draft operations intact and announce successful changes to
// the student whose schedule they modify. Private reads are not announcements.
const announceAdvisingChange = (operation, title) => async (viewer, studentId, ...args) => {
  const result = await operation(viewer, studentId, ...args);
  try {
    const student = await Student.findOne({ studentId, studentType: "ADVISING" }).select("_id user").lean();
    const assignment = student ? await AdvisorAssignment.findOne({ student: student._id, status: "ACTIVE" }).select("advisor").lean() : null;
    const advisor = assignment ? await Advisor.findById(assignment.advisor).select("user").lean() : null;
    if (student) await require("./notificationService").notifyAffectedUsers({
      actorUserId: viewer?.id,
      recipientUserIds: [student.user, advisor?.user],
      type: "ADVISING_SCHEDULE_UPDATED",
      title,
      message: `Student ${studentId}: ${title.toLowerCase()}.`,
      relatedEntity: { entityType: "Student", entityId: student._id },
    });
  } catch (error) {
    console.error("Failed to announce advising schedule change:", error);
  }
  return result;
};

module.exports = {
  graduatingWithinOneYear,
  activatedExtraHoursByCourse,
  validateDraftCoursesForReview,
  getMandatoryCourseCandidates,
  listAdvisingStudents,
  getAdvisingStudentDetails,
  getAdvisingStudentSummary,
  deriveWorkflow,
  createAdvisingDraft: announceAdvisingChange(createAdvisingDraft, "Advising draft created"),
  getEligibleAdvisingCourses,
  buildEligibleAdvisingCourses,
  getAdvisingCourseSlots,
  assignAdvisingCourseSlots: announceAdvisingChange(assignAdvisingCourseSlots, "Course slots assigned"),
  removeAdvisingCourseSlot: announceAdvisingChange(removeAdvisingCourseSlot, "Course slot removed"),
  addEligibleAdvisingCourse: announceAdvisingChange(addEligibleAdvisingCourse, "Course added to draft"),
  addMandatoryAdvisingCourse: announceAdvisingChange(addMandatoryAdvisingCourse, "Mandatory course added to draft"),
  removeAdvisingDraftCourse: announceAdvisingChange(removeAdvisingDraftCourse, "Course removed from draft"),
  submitExtraHoursRequest: announceAdvisingChange(submitExtraHoursRequest, "Extra-hours request submitted"),
  addBachelorProject: announceAdvisingChange(addBachelorProject, "Bachelor project added"),
  removeBachelorProject: announceAdvisingChange(removeBachelorProject, "Bachelor project removed"),
  addBachelorOfferingToDraft: announceAdvisingChange(addBachelorOfferingToDraft, "Bachelor offering added"),
  removeBachelorOfferingFromDraft: announceAdvisingChange(removeBachelorOfferingFromDraft, "Bachelor offering removed"),
  clearAdvisingDraft: announceAdvisingChange(clearAdvisingDraft, "Draft schedule cleared"),
};
