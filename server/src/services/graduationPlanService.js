const User = require("../models/User");
const Student = require("../models/Student");
const GraduationPlan = require("../models/GraduationPlan");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const ExitExamRequest = require("../models/ExitExamRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getAcademicHistory } = require("./academicHistoryService");
const { connection, Types } = require("mongoose");

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const SEASONS = ["WINTER", "SPRING", "SUMMER"];
const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const validHours = (hours) => Number.isFinite(hours) && hours >= 0 && hours <= Number.MAX_SAFE_INTEGER;
const sameHours = (first, second) => Math.abs(first - second) <= 0.00000001;
const referenceId = (value) => {
  const id = value instanceof Types.ObjectId ? value.toHexString() : value;
  return typeof id === "string" && OBJECT_ID_PATTERN.test(id) ? id.toLowerCase() : null;
};
const acceptanceDate = (value) => {
  const date = value instanceof Date ? value : typeof value === "string" && value.trim() ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalAllowance = (semester) =>
  semester >= 8 ? 24 : semester === 7 ? 28 : semester >= 5 ? 30 : semester >= 3 ? 34 : 0;

const resolveAdvisorAndStudent = async (viewer, studentId) => {
  if (viewer?.role !== "ADVISOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Advisors can create graduation plans.");
  }
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format.");
  }
  const [advisor, student] = await Promise.all([
    Advisor.findOne({ user: viewer.id, advisingSystemStatus: "ACTIVE" }).select("_id").lean(),
    Student.findOne({ studentId, studentType: "ADVISING" }).select("_id studentId currentSemester").lean(),
  ]);
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  if (!student) throw httpError(404, `No advising student with ID ${studentId} was found.`);
  return { advisor, student };
};

const futureTermsFor = async (date = new Date()) =>
  AcademicTerm.find({ termStartDate: { $gt: date } })
    .sort({ termStartDate: 1, _id: 1 }).limit(3)
    .select("academicYear season termStartDate").lean();

const creditLimitFor = (semester, probation, approvals) => {
  const base = normalAllowance(semester);
  const standardCreditHourLimit = base && probation ? Math.ceil(base * 0.75) : base;
  const approved = approvals.reduce((highest, request) =>
    Math.max(highest, Number(request.totalAllowedCreditHours) || 0), 0);
  return { standardCreditHourLimit, creditHourLimit: Math.max(standardCreditHourLimit, approved), approvedCreditHourLimit: approved };
};

const completesWithinOneYear = (plan, terms) => {
  if (!plan.terms?.length) return false;
  const plannedTerms = plan.terms.filter((term) => term.courses?.length);
  if (!plannedTerms.length) return true;

  const termsById = new Map(terms.map((term) => [String(term._id), term]));
  const positions = [];
  for (const plannedTerm of plannedTerms) {
    const term = termsById.get(referenceId(plannedTerm.academicTerm));
    const academicYear = /^(\d{4})\/(\d{4})$/.exec(term?.academicYear);
    const seasonIndex = SEASONS.indexOf(term?.season);
    if (!academicYear || Number(academicYear[2]) !== Number(academicYear[1]) + 1 || seasonIndex < 0) return false;
    positions.push(Number(academicYear[1]) * SEASONS.length + seasonIndex);
  }
  return Math.max(...positions) - Math.min(...positions) < SEASONS.length;
};

const getGraduationPlanBuilder = async (viewer, studentId) => {
  const { advisor, student } = await resolveAdvisorAndStudent(viewer, studentId);
  return loadGraduationWorkspace(viewer, advisor, student);
};

const loadGraduationWorkspace = async (viewer, advisor, student) => {
  const [history, terms] = await Promise.all([
    getAcademicHistory(viewer, student.studentId),
    futureTermsFor(),
  ]);
  const remainingIds = history.remainingCourses.map((course) => course.courseId);
  const [records, draft, exitExams, remainingCourseDocs] = await Promise.all([
    AcademicRecord.find({ student: student._id, status: "COMPLETED" }).select("course").lean(),
    GraduationPlan.findOne({ student: student._id, createdByAdvisor: advisor._id, status: "DRAFT" })
      .sort({ updatedAt: -1 }).lean(),
    ExitExamRequest.find({ student: student._id, status: { $in: ["PENDING", "APPROVED"] } }).select("_id failedCourse status").lean(),
    remainingIds.length ? Course.find({ _id: { $in: remainingIds } }).populate("prerequisites", "code name")
      .select("prerequisites").lean() : [],
  ]);
  const approvedLimitsByTerm = new Map();
  if (terms.length) {
    const approvals = await ExtraHoursRequest.find({
      student: student._id,
      academicTerm: { $in: terms.map((term) => term._id) },
      decisionStatus: "APPROVED",
      requestStatus: "OPEN",
      settlementStatus: { $in: ["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"] },
    }).select("academicTerm totalAllowedCreditHours").lean();
    for (const approval of approvals) {
      const key = String(approval.academicTerm);
      approvedLimitsByTerm.set(key, [...(approvedLimitsByTerm.get(key) || []), approval]);
    }
  }
  const probation = history.student.academicStanding === "PROBATION";
  const courseIds = new Set(history.remainingCourses.map((course) => course.courseId));
  const completedIds = new Set(records.map((record) => String(record.course)));
  const inProgressIds = new Set(history.currentCourses.map((course) => course.courseId));
  const prerequisiteByCourseId = new Map(remainingCourseDocs.map((course) => [String(course._id),
    (course.prerequisites || []).filter(Boolean).map((prerequisite) => ({
      courseId: String(prerequisite._id),
      code: prerequisite.code,
      name: prerequisite.name,
      completed: completedIds.has(String(prerequisite._id)),
      inProgress: inProgressIds.has(String(prerequisite._id)),
      isRemaining: courseIds.has(String(prerequisite._id)),
    })),
  ]));
  const termRows = terms.map((term, index) => ({
    id: String(term._id), academicYear: term.academicYear, season: term.season,
    ...creditLimitFor(student.currentSemester + index, probation, approvedLimitsByTerm.get(String(term._id)) || []),
  }));
  const plans = (draft?.terms || []).map((term) => ({
    academicTerm: String(term.academicTerm),
    courses: (term.courses || [])
      .filter((item) => !inProgressIds.has(String(item.course)) && (!item.viaExitExam ||
        exitExams.some((exam) => exam.status === "APPROVED" && String(exam.failedCourse) === String(item.course))))
      .map((item) => ({ courseId: String(item.course), viaExitExam: Boolean(item.viaExitExam) })),
  }));
  return {
    student: history.student,
    terms: termRows,
    remainingCourses: history.remainingCourses.map((course) => ({
      ...course,
      prerequisites: prerequisiteByCourseId.get(course.courseId) || [],
    })),
    pendingExitExamCourseIds: exitExams.filter((request) => request.status === "PENDING").map((request) => String(request.failedCourse)),
    approvedExitExams: exitExams.filter((request) => request.status === "APPROVED").map((request) => ({
      requestId: String(request._id), courseId: String(request.failedCourse),
    })),
    plan: draft ? { id: String(draft._id), status: draft.status, responseNote: draft.responseNote || "", terms: plans } : null,
  };
};

const missingPrerequisite = (course, termIndex, assignments) => course.prerequisites.find((prerequisite) => {
  if (prerequisite.completed || prerequisite.inProgress) return false;
  const planned = assignments.get(prerequisite.courseId);
  return !planned || planned.viaExitExam || planned.termIndex >= termIndex;
});

const normalizePlan = (workspace, terms, enforcePrerequisites) => {
  const termsById = new Map(workspace.terms.map((term) => [term.id, term]));
  const coursesById = new Map(workspace.remainingCourses.map((course) => [course.courseId, course]));
  const approvedExams = new Map(workspace.approvedExitExams.map((exam) => [exam.courseId, exam.requestId]));
  const assignments = new Map();
  const normalizedTerms = [];
  const seenTermIds = new Set();
  for (const termEntry of terms) {
    const termId = termEntry.academicTerm.toLowerCase();
    if (seenTermIds.has(termId)) throw httpError(400, "Each academic term can only appear once in a plan.");
    seenTermIds.add(termId);
    const term = termsById.get(termId);
    if (!term) throw httpError(400, "Plans may only use the next three available academic terms.");
    const courses = [];
    let totalCreditHours = 0;
    for (const entry of termEntry.courses) {
      const courseId = entry.courseId.toLowerCase();
      const course = coursesById.get(courseId);
      if (!course) throw httpError(400, "A planned course is not a remaining course for this student.");
      if (assignments.has(courseId)) throw httpError(400, `${course.code} can only be assigned once.`);
      if (entry.viaExitExam && !approvedExams.has(courseId)) {
        throw httpError(400, `${course.code} has no approved exit-exam request.`);
      }
      if (entry.viaExitExam && course.status !== "FAILED") {
        throw httpError(400, "An exit exam can only replace a failed course.");
      }
      if (!entry.viaExitExam && course.offeringSeasons.length && !course.offeringSeasons.includes(term.season)) {
        throw httpError(409, `${course.code} is not offered in ${term.season.toLowerCase()}.`);
      }
      assignments.set(courseId, { termIndex: workspace.terms.findIndex((candidate) => candidate.id === termId), viaExitExam: entry.viaExitExam });
      const creditHours = entry.viaExitExam ? 0 : course.creditHours;
      totalCreditHours += creditHours;
      courses.push({ course: courseId, academicTerm: termId, creditHours,
        viaExitExam: Boolean(entry.viaExitExam), ...(entry.viaExitExam ? { exitExamRequest: approvedExams.get(courseId) } : {}) });
    }
    if (totalCreditHours > term.creditHourLimit) {
      throw httpError(409, `${term.season} ${term.academicYear} exceeds its ${term.creditHourLimit}-hour limit.`);
    }
    normalizedTerms.push({ academicTerm: termId, totalCreditHours, courses });
  }
  normalizedTerms.sort((a, b) =>
    workspace.terms.findIndex((term) => term.id === a.academicTerm) -
    workspace.terms.findIndex((term) => term.id === b.academicTerm));
  if (enforcePrerequisites) {
    for (const [courseId, assignment] of assignments) {
      if (assignment.viaExitExam) continue;
      const course = coursesById.get(courseId);
      const prerequisite = missingPrerequisite(course, assignment.termIndex, assignments);
      if (prerequisite) {
        throw httpError(409, `${course.code} must be planned after prerequisite ${prerequisite.code}.`);
      }
    }
  }
  if ([...assignments.values()].filter((assignment) => assignment.viaExitExam).length > 1) {
    throw httpError(409, "Only one approved exit exam may replace a remaining course.");
  }
  return { assignments, normalizedTerms, approvedExams };
};

const saveGraduationPlan = async (viewer, studentId, body) => {
  const { advisor, student } = await resolveAdvisorAndStudent(viewer, studentId);
  const workspace = await loadGraduationWorkspace(viewer, advisor, student);
  const { assignments, normalizedTerms, approvedExams } = normalizePlan(workspace, body.terms, body.action === "SUBMIT");
  if (body.action === "SUBMIT") {
    const unassigned = workspace.remainingCourses.filter((course) => !assignments.has(course.courseId));
    const incompletePlanMessage = "Assign every remaining course before submitting, or leave one failed course with a pending or approved exit exam request.";
    if (unassigned.length > 1) {
      throw httpError(409, incompletePlanMessage);
    }
    const exitExamCount = [...assignments.values()].filter((assignment) => assignment.viaExitExam).length;
    if (exitExamCount + unassigned.length > 1) {
      throw httpError(409, "Only one exit exam may replace a remaining course.");
    }
    if (unassigned.length === 1) {
      const course = unassigned[0];
      if (course.status !== "FAILED") throw httpError(409, "An exit exam can only replace a failed course.");
      const requestId = approvedExams.get(course.courseId) || (await ExitExamRequest.findOne({
        student: student._id, failedCourse: course.courseId, status: { $in: ["PENDING", "APPROVED"] },
      }).select("_id").lean())?._id;
      if (!requestId) throw httpError(409, incompletePlanMessage);
      const finalTerm = normalizedTerms[normalizedTerms.length - 1];
      if (!finalTerm) throw httpError(409, "Add at least one future term before submitting the plan.");
      finalTerm.courses.push({ course: course.courseId, academicTerm: finalTerm.academicTerm, creditHours: 0,
        viaExitExam: true, exitExamRequest: requestId });
    }
  }
  let plan = await GraduationPlan.findOne({ student: student._id, createdByAdvisor: advisor._id, status: "DRAFT" });
  if (!plan) {
    plan = new GraduationPlan({ student: student._id, createdByAdvisor: advisor._id, status: "DRAFT" });
  }
  plan.terms = normalizedTerms;
  if (body.action === "SUBMIT") {
    plan.status = "SUBMITTED";
    plan.submittedAt = new Date();
    plan.responseNote = "";
  }
  await plan.save();
  return { id: String(plan._id), status: plan.status, message: body.action === "SUBMIT" ? "Graduation plan submitted." : "Graduation plan saved as a private draft." };
};

const requestGraduationExitExam = async (viewer, studentId, { courseId, reason, terms }) => {
  const { advisor, student } = await resolveAdvisorAndStudent(viewer, studentId);
  const workspace = await loadGraduationWorkspace(viewer, advisor, student);
  if (!workspace.terms.length) throw httpError(409, "Configure future academic terms before requesting an exit exam.");
  const { assignments, normalizedTerms, approvedExams } = normalizePlan(workspace, terms, true);
  const remaining = workspace.remainingCourses.filter((course) => !assignments.has(course.courseId));
  const [course] = remaining;
  if (remaining.length !== 1 || course.status !== "FAILED" || course.courseId !== courseId.toLowerCase() ||
      [...assignments.values()].some((assignment) => assignment.viaExitExam)) {
    throw httpError(409, "Place all courses except one failed course before requesting an exit exam.");
  }
  const hoursByTerm = new Map(normalizedTerms.map((term) => [String(term.academicTerm), term.totalCreditHours]));
  const canRepeat = workspace.terms.some((term, index) =>
    (!course.offeringSeasons.length || course.offeringSeasons.includes(term.season)) &&
    (hoursByTerm.get(term.id) || 0) + course.creditHours <= term.creditHourLimit &&
    !missingPrerequisite(course, index, assignments)
  );
  if (canRepeat) throw httpError(409, "This course can still be repeated in a future term of the graduation plan.");
  if (approvedExams.has(course.courseId)) throw httpError(409, "An approved exit exam already exists for this course.");
  if (workspace.pendingExitExamCourseIds.includes(course.courseId)) {
    throw httpError(409, "An exit exam request is already pending for this course.");
  }
  try {
    await ExitExamRequest.init();
    const request = await ExitExamRequest.create({
      student: student._id,
      advisor: advisor._id,
      failedCourse: course.courseId,
      reason,
      requestedFromGraduationPlan: true,
    });
    return { id: String(request._id), courseId: course.courseId, status: request.status, message: "Exit exam request submitted for review." };
  } catch (error) {
    if (error.code === 11000) throw httpError(409, "An exit exam request is already pending for this course.");
    throw error;
  }
};

const getMyAdvisorGraduationPlans = async (viewer) => {
  if (viewer?.role !== "ADVISOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Advisors can view their graduation plans.");
  }
  const advisor = await Advisor.findOne({ user: viewer.id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  const assignments = await AdvisorAssignment.find({ advisor: advisor._id, status: "ACTIVE" })
    .select("student").lean();
  const studentIds = assignments.map((assignment) => assignment.student);
  const students = studentIds.length ? await Student.find({
    _id: { $in: studentIds },
    studentType: "ADVISING",
    currentSemester: { $gte: 8 },
  })
    .select("studentId major user")
    .populate("user", "fullName")
    .sort({ studentId: 1 }).lean() : [];
  const [drafts, plans] = await Promise.all([
    studentIds.length ? GraduationPlan.find({ createdByAdvisor: advisor._id, student: { $in: studentIds }, status: "DRAFT" })
      .select("_id student updatedAt createdAt").sort({ updatedAt: -1, _id: -1 }).lean() : [],
    studentIds.length ? GraduationPlan.find({ createdByAdvisor: advisor._id, student: { $in: studentIds }, status: { $ne: "DRAFT" } })
      .select("student status terms submittedAt updatedAt createdAt")
      .populate({ path: "student", select: "studentId major user", populate: { path: "user", select: "fullName" } })
      .sort({ updatedAt: -1, _id: -1 }).lean() : [],
  ]);
  const draftByStudent = new Map();
  for (const draft of drafts) {
    const key = String(draft.student);
    if (!draftByStudent.has(key)) draftByStudent.set(key, draft);
  }
  const submittedStudentIds = new Set(plans.map((plan) => referenceId(plan.student?._id)).filter(Boolean));
  const studentRows = students.filter((student) => !submittedStudentIds.has(String(student._id))).map((student) => {
    const draft = draftByStudent.get(String(student._id));
    return {
      id: String(student._id),
      studentId: student.studentId,
      studentName: student.user?.fullName || "Student unavailable",
      major: student.major,
      draft: draft ? {
        id: String(draft._id),
        updatedAt: draft.updatedAt || draft.createdAt || null,
      } : null,
    };
  });
  const submittedRows = plans.map((plan) => {
    const student = plan.student;
    return {
      id: String(plan._id),
      studentId: student?.studentId || "Unavailable",
      studentName: student?.user?.fullName || "Student unavailable",
      major: student?.major || "",
      status: plan.status,
      updatedAt: plan.updatedAt || plan.createdAt || null,
      submittedAt: plan.submittedAt || null,
      courseCount: (plan.terms || []).reduce((sum, term) => sum + (term.courses || []).length, 0),
      termCount: (plan.terms || []).length,
    };
  });
  return { students: studentRows, submitted: submittedRows };
};

const getMyAdvisorSubmittedPlan = async (viewer, planId) => {
  if (viewer?.role !== "ADVISOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Advisors can view submitted graduation plans.");
  }
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const advisor = await Advisor.findOne({ user: viewer.id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  const plan = await GraduationPlan.findOne({ _id: planId, createdByAdvisor: advisor._id, status: { $ne: "DRAFT" } })
    .select("student status terms responseNote submittedAt decidedAt")
    .populate({ path: "student", select: "studentId major user", populate: { path: "user", select: "fullName" } })
    .populate("terms.courses.exitExamRequest", "status reason responseNote")
    .lean();
  if (!plan) throw httpError(404, "Submitted graduation plan not found.");
  const courseIds = new Set();
  const termIds = new Set();
  for (const term of Array.isArray(plan.terms) ? plan.terms : []) {
    const termId = referenceId(term?.academicTerm);
    if (termId) termIds.add(termId);
    for (const item of Array.isArray(term?.courses) ? term.courses : []) {
      const courseId = referenceId(item?.course);
      if (courseId) courseIds.add(courseId);
    }
  }
  const [courses, terms] = await Promise.all([
    courseIds.size ? Course.find({ _id: { $in: [...courseIds] } }).select("code name creditHours").lean() : [],
    termIds.size ? AcademicTerm.find({ _id: { $in: [...termIds] } }).select("academicYear season").lean() : [],
  ]);
  const student = plan.student;
  return {
    id: String(plan._id),
    status: plan.status,
    submittedAt: acceptanceDate(plan.submittedAt),
    student: {
      studentId: student?.studentId || "Unavailable",
      fullName: student?.user?.fullName || "Student unavailable",
      major: student?.major || "",
    },
    ...planSummary(plan, new Map(courses.map((course) => [String(course._id), course])),
      new Map(terms.map((term) => [String(term._id), term]))),
  };
};

const getCoordinatorGraduationPlans = async (filters = {}) => {
  const query = { status: filters.status || { $in: ["SUBMITTED", "ACCEPTED", "REJECTED"] } };
  if (filters.advisor) query.createdByAdvisor = filters.advisor;
  if (filters.submittedFrom || filters.submittedTo) {
    query.submittedAt = {};
    if (filters.submittedFrom) {
      const from = new Date(filters.submittedFrom);
      from.setUTCHours(0, 0, 0, 0);
      query.submittedAt.$gte = from;
    }
    if (filters.submittedTo) {
      const to = new Date(filters.submittedTo);
      to.setUTCHours(23, 59, 59, 999);
      query.submittedAt.$lte = to;
    }
  }
  if (filters.search?.trim()) {
    const pattern = new RegExp(escapeRegex(filters.search.trim()), "i");
    const [students, matchingUsers] = await Promise.all([
      Student.find({ studentType: "ADVISING", studentId: pattern }).select("_id").lean(),
      User.find({ role: "ADVISOR", $or: [{ fullName: pattern }, { email: pattern }] }).select("_id").lean(),
    ]);
    const matchingAdvisors = matchingUsers.length
      ? await Advisor.find({ user: { $in: matchingUsers.map((user) => user._id) } }).select("_id").lean()
      : [];
    const advisorIds = matchingAdvisors.map((advisor) => advisor._id);
    const alternatives = [];
    if (students.length) alternatives.push({ student: { $in: students.map((student) => student._id) } });
    if (advisorIds.length) alternatives.push({ createdByAdvisor: { $in: advisorIds } });
    query.$or = alternatives.length ? alternatives : [{ _id: { $exists: false } }];
  }
  const [plans, allAdvisorIds] = await Promise.all([
    GraduationPlan.find(query)
      .select("student createdByAdvisor status terms submittedAt updatedAt")
      .populate({ path: "student", select: "studentId user", populate: { path: "user", select: "fullName" } })
      .populate({ path: "createdByAdvisor", select: "user", populate: { path: "user", select: "fullName email" } })
      .sort({ submittedAt: -1, _id: -1 }).lean(),
    GraduationPlan.distinct("createdByAdvisor", { status: { $in: ["SUBMITTED", "ACCEPTED", "REJECTED"] } }),
  ]);
  const advisors = allAdvisorIds.length
    ? await Advisor.find({ _id: { $in: allAdvisorIds } }).select("user")
      .populate("user", "fullName email").sort({ _id: 1 }).lean()
    : [];
  return {
    plans: plans.map((plan) => ({
      id: String(plan._id),
      studentId: plan.student?.studentId || "Unavailable",
      studentName: plan.student?.user?.fullName || "Student unavailable",
      advisor: {
        name: plan.createdByAdvisor?.user?.fullName || "Advisor unavailable",
        email: plan.createdByAdvisor?.user?.email || "",
      },
      submittedAt: acceptanceDate(plan.submittedAt),
      status: plan.status,
    })),
    advisors: advisors.filter((advisor) => advisor.user).map((advisor) => ({
      id: String(advisor._id),
      name: advisor.user.fullName || advisor.user.email,
      email: advisor.user.email || "",
    })),
    total: plans.length,
  };
};

const exitExamNeedsApproval = (plan) => (plan.terms || []).some((term) =>
  (term.courses || []).some((item) => item.viaExitExam && item.exitExamRequest !== undefined &&
    item.exitExamRequest?.status !== "APPROVED"));

const getCoordinatorGraduationPlan = async (planId) => {
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const plan = await GraduationPlan.findOne({ _id: planId, status: { $in: ["SUBMITTED", "ACCEPTED", "REJECTED"] } })
    .select("student createdByAdvisor status terms responseNote submittedAt decidedAt createdAt")
    .populate({ path: "student", select: "studentId major user", populate: { path: "user", select: "fullName" } })
    .populate({ path: "createdByAdvisor", select: "user", populate: { path: "user", select: "fullName email" } })
    .populate("terms.courses.exitExamRequest", "status reason responseNote")
    .lean();
  if (!plan) throw httpError(404, "Submitted graduation plan not found.");
  const courseIds = new Set();
  const termIds = new Set();
  for (const term of Array.isArray(plan.terms) ? plan.terms : []) {
    const termId = referenceId(term?.academicTerm);
    if (termId) termIds.add(termId);
    for (const item of Array.isArray(term?.courses) ? term.courses : []) {
      const courseId = referenceId(item?.course);
      if (courseId) courseIds.add(courseId);
    }
  }
  const [courses, terms] = await Promise.all([
    courseIds.size ? Course.find({ _id: { $in: [...courseIds] } }).select("code name creditHours").lean() : [],
    termIds.size ? AcademicTerm.find({ _id: { $in: [...termIds] } }).select("academicYear season").lean() : [],
  ]);
  const student = plan.student;
  const advisor = plan.createdByAdvisor?.user;
  return {
    status: plan.status,
    submittedAt: acceptanceDate(plan.submittedAt),
    student: {
      studentId: student?.studentId || "Unavailable",
      fullName: student?.user?.fullName || "Student unavailable",
      major: student?.major || "",
    },
    advisor: { name: advisor?.fullName || "Advisor unavailable", email: advisor?.email || "" },
    completionWithinOneYear: completesWithinOneYear(plan, terms),
    exitExamNeedsApproval: exitExamNeedsApproval(plan),
    ...planSummary(plan, new Map(courses.map((course) => [String(course._id), course])),
      new Map(terms.map((term) => [String(term._id), term]))),
  };
};

const requireGraduationPlanCoordinator = async (viewer) => {
  if (viewer?.role !== "COORDINATOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Coordinators can decide graduation plans.");
  }
  const coordinator = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!coordinator || coordinator.role !== "COORDINATOR" || coordinator.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Coordinator account is required.");
  }
  return coordinator;
};

const planDecisionUpdate = (status, fields) => ({
  $set: { ...fields, status },
  ...(status === "DRAFT" ? { $inc: { rejectionCount: 1 } } : {}),
});

const requirePlanCompletionWithinOneYear = async (plan, session) => {
  const termIds = [...new Set((plan.terms || []).map((term) => referenceId(term.academicTerm)).filter(Boolean))];
  const terms = termIds.length
    ? await AcademicTerm.find({ _id: { $in: termIds } }).select("academicYear season").session(session ?? null).lean()
    : [];
  if (!completesWithinOneYear(plan, terms)) {
    throw httpError(409, "This plan cannot be accepted because its planned requirements do not fit within three consecutive academic seasons. Reject it with a note so the Advisor can revise it.");
  }
};

const decideCoordinatorGraduationPlan = async (viewer, planId, decision) => {
  const coordinator = await requireGraduationPlanCoordinator(viewer);
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const filter = { _id: planId, status: "SUBMITTED" };
  if (decision.status === "ACCEPTED") {
    const submittedPlan = await GraduationPlan.findOne(filter)
      .select("terms submittedAt createdAt").populate("terms.courses.exitExamRequest", "status").lean();
    if (!submittedPlan) {
      const exists = await GraduationPlan.exists({ _id: planId });
      if (!exists) throw httpError(404, "Submitted graduation plan not found.");
      throw httpError(409, "This graduation plan is no longer awaiting a Coordinator decision.");
    }
    if (exitExamNeedsApproval(submittedPlan)) {
      throw httpError(409, "This plan can be accepted once its linked exit exam request is approved.");
    }
    await requirePlanCompletionWithinOneYear(submittedPlan);
    filter.submittedAt = submittedPlan.submittedAt ?? null;
  }
  const nextStatus = decision.status === "REJECTED" ? "DRAFT" : "ACCEPTED";
  const update = planDecisionUpdate(nextStatus, {
    responseNote: decision.responseNote.trim(),
    decidedAt: new Date(),
    decidedBy: coordinator._id,
  });
  const saved = await GraduationPlan.findOneAndUpdate(
    filter, update, { new: true, runValidators: true }
  ).select("_id status").lean();
  if (!saved) {
    const exists = await GraduationPlan.exists({ _id: planId });
    if (!exists) throw httpError(404, "Submitted graduation plan not found.");
    throw httpError(409, "This graduation plan is no longer awaiting a Coordinator decision.");
  }
  return {
    id: String(saved._id),
    status: saved.status,
    message: decision.status === "REJECTED"
      ? "Plan rejected and returned to the Advisor as a private draft."
      : "Graduation plan accepted.",
  };
};

const decideCoordinatorGraduationExitExam = async (viewer, planId, decision) => {
  const coordinator = await requireGraduationPlanCoordinator(viewer);
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const rejected = decision.status === "REJECTED";
  const planStatus = rejected || decision.planStatus === "REJECTED" ? "DRAFT" : decision.planStatus || "SUBMITTED";
  const exitExamStatus = rejected ? "REJECTED" : "APPROVED";
  const fields = {
    responseNote: decision.responseNote.trim(),
    decidedAt: new Date(),
    decidedBy: coordinator._id,
  };

  await connection.transaction(async (session) => {
    const plan = await GraduationPlan.findById(planId).select("student status terms submittedAt createdAt").session(session).lean();
    if (!plan) throw httpError(404, "Submitted graduation plan not found.");
    if (plan.status !== "SUBMITTED") throw httpError(409, "This graduation plan is no longer awaiting a Coordinator decision.");
    const exams = (plan.terms || []).flatMap((term) => (term.courses || []).filter((course) => course.viaExitExam));
    const [exam] = exams;
    if (exams.length !== 1 || !referenceId(exam.exitExamRequest)) {
      throw httpError(409, "This graduation plan does not have one linked exit exam request.");
    }
    if (planStatus === "ACCEPTED") await requirePlanCompletionWithinOneYear(plan, session);
    // Write the plan in both branches so a concurrent plan decision conflicts with the exam decision.
    const update = planStatus === "SUBMITTED"
      ? { $inc: { __v: 1 } }
      : planDecisionUpdate(planStatus, { ...fields, responseNote: decision.planResponseNote.trim() });
    const updatedPlan = await GraduationPlan.updateOne(
      { _id: planId, status: "SUBMITTED" }, update, { session, runValidators: true }
    );
    if (!updatedPlan.matchedCount) throw httpError(409, "This graduation plan is no longer awaiting a Coordinator decision.");
    const updatedExam = await ExitExamRequest.updateOne({
      _id: exam.exitExamRequest,
      student: plan.student,
      failedCourse: exam.course,
      status: "PENDING",
    }, { $set: { ...fields, status: exitExamStatus } }, { session, runValidators: true });
    if (!updatedExam.matchedCount) throw httpError(409, "The linked exit exam request is no longer pending.");
  });

  return {
    status: planStatus,
    exitExamStatus,
    message: rejected ? "Exit exam rejected and plan returned to the Advisor as a private draft." : {
      DRAFT: "Exit exam accepted and plan returned to the Advisor as a private draft.",
      ACCEPTED: "Exit exam and graduation plan accepted.",
      SUBMITTED: "Exit exam accepted. The graduation plan is still pending a decision.",
    }[planStatus],
  };
};

const deleteMyDraftGraduationPlan = async (viewer, planId) => {
  if (viewer?.role !== "ADVISOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Advisors can delete their graduation plans.");
  }
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const advisor = await Advisor.findOne({ user: viewer.id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  const plan = await GraduationPlan.findOne({ _id: planId, createdByAdvisor: advisor._id });
  if (!plan) throw httpError(404, "Graduation plan not found.");
  if (plan.status !== "DRAFT") throw httpError(409, "Only an unsubmitted draft can be deleted.");
  await plan.deleteOne();
  return { message: "Graduation draft deleted." };
};

// Requirement 114: identity comes from the persisted account/profile, never a
// student identifier or student-type claim supplied by the client.
const requireAdvisingStudent = async (viewer) => {
  if (viewer?.role !== "STUDENT" || !referenceId(viewer.id)) {
    throw httpError(403, "Accepted graduation plans are available to advising students only.");
  }
  const user = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Student account is required.");
  }
  const student = await Student.findOne({ user: user._id }).select("_id studentType").lean();
  if (!student) throw httpError(404, "No student profile is linked to this account.");
  if (student.studentType !== "ADVISING") {
    throw httpError(403, "Accepted graduation plans are available to advising students only.");
  }
  return student;
};

const paginationFor = (options) => {
  if (!options || typeof options !== "object" || Array.isArray(options) ||
      Object.keys(options).some((key) => !["page", "limit"].includes(key))) {
    throw httpError(400, "Only graduation-plan page and limit parameters are supported.");
  }
  const page = Object.hasOwn(options, "page") ? options.page : 1;
  const limit = Object.hasOwn(options, "limit") ? options.limit : 10;
  if (!Number.isInteger(page) || page < 1 || page > 1000000 ||
      !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw httpError(400, "A valid page and a limit between 1 and 50 are required.");
  }
  return { page, limit };
};

const unavailablePlan = (summary) => ({
  ...summary,
  detailsAvailable: false,
  terms: [],
  totalCreditHours: null,
  message: "This accepted plan has incomplete or inconsistent course or term details. Contact your advising team for help.",
});

// Requirement 114: display the accepted snapshot's planned hours, rather than
// changing it when catalogue credits, offerings or the student's history change.
const planSummary = (plan, courses, academicTerms) => {
  const summary = {
    id: String(plan._id),
    acceptedAt: acceptanceDate(plan.decidedAt),
    coordinatorNote: typeof plan.responseNote === "string" ? plan.responseNote : "",
  };
  if (!Array.isArray(plan.terms)) return unavailablePlan(summary);
  const terms = [];
  let totalCreditHours = 0;
  for (const term of plan.terms) {
    const termId = referenceId(term?.academicTerm);
    const academicTerm = academicTerms.get(termId);
    if (!term || !academicTerm || typeof academicTerm.academicYear !== "string" || !/^\d{4}\/\d{4}$/.test(academicTerm.academicYear) ||
        !SEASONS.includes(academicTerm.season) || !Array.isArray(term.courses) || !validHours(term.totalCreditHours)) {
      return unavailablePlan(summary);
    }
    const plannedCourses = [];
    let courseHours = 0;
    for (const item of term.courses) {
      const courseId = referenceId(item?.course);
      const course = courses.get(courseId);
      if (!item || !course || referenceId(item.academicTerm) !== termId || !validHours(item.creditHours) ||
          typeof course.code !== "string" || !course.code.trim() || typeof course.name !== "string" || !course.name.trim() ||
          (item.viaExitExam !== undefined && typeof item.viaExitExam !== "boolean")) {
        return unavailablePlan(summary);
      }
      courseHours += item.creditHours;
      plannedCourses.push({ courseId, code: course.code, name: course.name,
        creditHours: item.creditHours, viaExitExam: item.viaExitExam === true,
        ...(item.viaExitExam && validHours(course.creditHours) ? { catalogCreditHours: course.creditHours } : {}),
        ...(item.viaExitExam && typeof item.exitExamRequest?.reason === "string" ? { exitExamReason: item.exitExamRequest.reason } : {}),
        ...(item.viaExitExam && typeof item.exitExamRequest?.responseNote === "string" ? { exitExamResponseNote: item.exitExamRequest.responseNote } : {}),
        ...(item.exitExamRequest?.status ? { exitExamStatus: item.exitExamRequest.status } : {}) });
    }
    if (!validHours(courseHours) || !sameHours(courseHours, term.totalCreditHours)) return unavailablePlan(summary);
    totalCreditHours += term.totalCreditHours;
    terms.push({ academicTerm: { id: termId, academicYear: academicTerm.academicYear, season: academicTerm.season },
      totalCreditHours: term.totalCreditHours, courses: plannedCourses });
  }
  if (!validHours(totalCreditHours)) return unavailablePlan(summary);
  return { ...summary, detailsAvailable: true, terms, totalCreditHours, message: "" };
};

const getMyAcceptedGraduationPlans = async (viewer, options = {}) => {
  const student = await requireAdvisingStudent(viewer);
  const { page, limit } = paginationFor(options);
  // Coordinator acceptance belongs to requirement 113. ACCEPTED is the same
  // authoritative state used by the existing graduation/extra-hours reader;
  // optional legacy decision metadata does not invent a different visibility rule.
  const filter = { student: student._id, status: "ACCEPTED" };
  // Requirement 114: page IDs and count must use the same accepted set even
  // when the Coordinator accepts another plan during this read. Keep the
  // facet small; full plan documents can exceed one aggregate result's limit.
  let snapshot;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const [selection] = await GraduationPlan.aggregate([
      { $match: filter },
      { $project: { _id: 1, decidedAt: 1 } },
      { $facet: {
        rows: [{ $sort: { decidedAt: -1, _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: "count" }],
      } },
    ]);
    const ids = (selection?.rows || []).map((row) => row._id);
    const selected = ids.length ? await GraduationPlan.find({ ...filter, _id: { $in: ids } })
      .select("terms responseNote decidedAt").lean() : [];
    // An external deletion/status change must not leak a private plan or leave
    // a contradictory page. Retry once, then let the student refresh safely.
    if (selected.length !== ids.length) continue;
    const byId = new Map(selected.map((plan) => [String(plan._id), plan]));
    snapshot = { plans: ids.map((id) => byId.get(String(id))), total: selection?.total?.[0]?.count || 0 };
    break;
  }
  if (!snapshot) throw httpError(409, "Your accepted plans changed while loading. Refresh to see the latest plans.");
  const { plans, total } = snapshot;
  const courseIds = new Set();
  const termIds = new Set();
  for (const plan of plans) {
    for (const term of Array.isArray(plan.terms) ? plan.terms : []) {
      const termId = referenceId(term?.academicTerm);
      if (termId) termIds.add(termId);
      for (const item of Array.isArray(term?.courses) ? term.courses : []) {
        const courseId = referenceId(item?.course);
        if (courseId) courseIds.add(courseId);
      }
    }
  }
  // Bulk reference reads avoid nullable nested-populate rows and never silently
  // remove a planned course when its catalogue record has disappeared.
  const [courses, terms] = await Promise.all([
    courseIds.size ? Course.find({ _id: { $in: [...courseIds] } }).select("code name").lean() : [],
    termIds.size ? AcademicTerm.find({ _id: { $in: [...termIds] } }).select("academicYear season").lean() : [],
  ]);
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  const termById = new Map(terms.map((term) => [String(term._id), term]));
  return {
    plans: plans.map((plan) => planSummary(plan, courseById, termById)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

module.exports = {
  getMyAcceptedGraduationPlans,
  getGraduationPlanBuilder,
  saveGraduationPlan,
  requestGraduationExitExam,
  getMyAdvisorGraduationPlans,
  getMyAdvisorSubmittedPlan,
  getCoordinatorGraduationPlans,
  getCoordinatorGraduationPlan,
  decideCoordinatorGraduationPlan,
  decideCoordinatorGraduationExitExam,
  deleteMyDraftGraduationPlan,
};
