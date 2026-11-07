const User = require("../models/User");
const Student = require("../models/Student");
const GraduationPlan = require("../models/GraduationPlan");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const Advisor = require("../models/Advisor");
const ExitExamRequest = require("../models/ExitExamRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getAcademicHistory } = require("./academicHistoryService");
const { Types } = require("mongoose");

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

const getGraduationPlanBuilder = async (viewer, studentId) => {
  const { advisor, student } = await resolveAdvisorAndStudent(viewer, studentId);
  const [history, terms] = await Promise.all([
    getAcademicHistory(viewer, studentId),
    futureTermsFor(),
  ]);
  const remainingIds = history.remainingCourses.map((course) => course.courseId);
  const [records, draft, approvedExams, remainingCourseDocs] = await Promise.all([
    AcademicRecord.find({ student: student._id, status: "COMPLETED" }).select("course").lean(),
    GraduationPlan.findOne({ student: student._id, createdByAdvisor: advisor._id, status: "DRAFT" })
      .sort({ updatedAt: -1 }).lean(),
    ExitExamRequest.find({ student: student._id, status: "APPROVED" }).select("_id failedCourse").lean(),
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
  const prerequisiteByCourseId = new Map(remainingCourseDocs.map((course) => [String(course._id),
    (course.prerequisites || []).filter(Boolean).map((prerequisite) => ({
      courseId: String(prerequisite._id),
      code: prerequisite.code,
      name: prerequisite.name,
      completed: completedIds.has(String(prerequisite._id)),
      isRemaining: courseIds.has(String(prerequisite._id)),
    })),
  ]));
  const termRows = terms.map((term, index) => ({
    id: String(term._id), academicYear: term.academicYear, season: term.season,
    ...creditLimitFor(student.currentSemester + index, probation, approvedLimitsByTerm.get(String(term._id)) || []),
  }));
  const plans = (draft?.terms || []).map((term) => ({
    academicTerm: String(term.academicTerm),
    courses: (term.courses || []).map((item) => ({ courseId: String(item.course), viaExitExam: Boolean(item.viaExitExam) })),
  }));
  return {
    student: history.student,
    terms: termRows,
    remainingCourses: history.remainingCourses.map((course) => ({
      ...course,
      prerequisites: prerequisiteByCourseId.get(course.courseId) || [],
    })),
    approvedExitExams: approvedExams.map((request) => ({
      requestId: String(request._id), courseId: String(request.failedCourse),
    })),
    plan: draft ? { id: String(draft._id), status: draft.status, terms: plans } : null,
  };
};

const saveGraduationPlan = async (viewer, studentId, body) => {
  const { advisor, student } = await resolveAdvisorAndStudent(viewer, studentId);
  const workspace = await getGraduationPlanBuilder(viewer, studentId);
  const termsById = new Map(workspace.terms.map((term) => [term.id, term]));
  const coursesById = new Map(workspace.remainingCourses.map((course) => [course.courseId, course]));
  const approvedExams = new Map(workspace.approvedExitExams.map((exam) => [exam.courseId, exam.requestId]));
  const assignments = new Map();
  const normalizedTerms = [];
  const seenTermIds = new Set();
  for (const termEntry of body.terms) {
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
  for (const [courseId, assignment] of assignments) {
    if (assignment.viaExitExam) continue;
    const course = coursesById.get(courseId);
    for (const prerequisite of course.prerequisites) {
      if (prerequisite.completed) continue;
      const prerequisiteAssignment = assignments.get(prerequisite.courseId);
      if (!prerequisiteAssignment || prerequisiteAssignment.viaExitExam || prerequisiteAssignment.termIndex >= assignment.termIndex) {
        if (body.action === "SUBMIT") throw httpError(409, `${course.code} must be planned after prerequisite ${prerequisite.code}.`);
      }
    }
  }
  if ([...assignments.values()].filter((assignment) => assignment.viaExitExam).length > 1) {
    throw httpError(409, "Only one approved exit exam may replace a remaining course.");
  }
  if (body.action === "SUBMIT") {
    const unassigned = workspace.remainingCourses.filter((course) => !assignments.has(course.courseId));
    if (unassigned.length > 1 || unassigned.some((course) => !approvedExams.has(course.courseId))) {
      throw httpError(409, "Assign every remaining course before submitting, or leave only one course covered by an approved exit-exam request.");
    }
    const exitExamCount = [...assignments.values()].filter((assignment) => assignment.viaExitExam).length;
    if (exitExamCount + unassigned.length > 1) {
      throw httpError(409, "Only one approved exit exam may replace a remaining course.");
    }
    if (unassigned.length === 1) {
      const course = unassigned[0];
      if (course.status !== "FAILED") throw httpError(409, "An exit exam can only replace a failed course.");
      const finalTerm = normalizedTerms[normalizedTerms.length - 1];
      if (!finalTerm) throw httpError(409, "Add at least one future term before submitting the plan.");
      finalTerm.courses.push({ course: course.courseId, academicTerm: finalTerm.academicTerm, creditHours: 0,
        viaExitExam: true, exitExamRequest: approvedExams.get(course.courseId) });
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
  }
  await plan.save();
  return { id: String(plan._id), status: plan.status, message: body.action === "SUBMIT" ? "Graduation plan submitted." : "Graduation plan saved as a private draft." };
};

const getMyAdvisorGraduationPlans = async (viewer) => {
  if (viewer?.role !== "ADVISOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Advisors can view their graduation plans.");
  }
  const advisor = await Advisor.findOne({ user: viewer.id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  const students = await Student.find({ studentType: "ADVISING" })
    .select("studentId major user")
    .populate("user", "fullName")
    .sort({ studentId: 1 }).lean();
  const studentIds = students.map((student) => student._id);
  const [drafts, plans] = await Promise.all([
    studentIds.length ? GraduationPlan.find({ createdByAdvisor: advisor._id, student: { $in: studentIds }, status: "DRAFT" })
      .select("_id student updatedAt createdAt").sort({ updatedAt: -1, _id: -1 }).lean() : [],
    GraduationPlan.find({ createdByAdvisor: advisor._id, status: { $ne: "DRAFT" } })
      .select("student status terms submittedAt updatedAt createdAt")
      .populate({ path: "student", select: "studentId major user", populate: { path: "user", select: "fullName" } })
      .sort({ updatedAt: -1, _id: -1 }).lean(),
  ]);
  const draftByStudent = new Map();
  for (const draft of drafts) {
    const key = String(draft.student);
    if (!draftByStudent.has(key)) draftByStudent.set(key, draft);
  }
  const studentRows = students.map((student) => {
    const draft = draftByStudent.get(String(student._id));
    return {
      id: String(student._id),
      studentId: student.studentId,
      studentName: student.user?.fullName || "Student unavailable",
      major: student.major,
      draft: draft ? {
        id: String(draft._id),
        displayId: `GP-${String(draft._id).slice(-6).toUpperCase()}`,
        updatedAt: draft.updatedAt || draft.createdAt || null,
      } : null,
    };
  });
  const submittedRows = plans.map((plan) => {
    const student = plan.student;
    return {
      id: String(plan._id),
      displayId: `GP-${String(plan._id).slice(-6).toUpperCase()}`,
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
    courseIds.size ? Course.find({ _id: { $in: [...courseIds] } }).select("code name").lean() : [],
    termIds.size ? AcademicTerm.find({ _id: { $in: [...termIds] } }).select("academicYear season").lean() : [],
  ]);
  const student = plan.student;
  return {
    id: String(plan._id),
    displayId: `GP-${String(plan._id).slice(-6).toUpperCase()}`,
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
        creditHours: item.creditHours, viaExitExam: item.viaExitExam === true });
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
  const [plans, total] = await Promise.all([
    GraduationPlan.find(filter).select("terms responseNote decidedAt")
      .sort({ decidedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    GraduationPlan.countDocuments(filter),
  ]);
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
  getMyAdvisorGraduationPlans,
  getMyAdvisorSubmittedPlan,
  deleteMyDraftGraduationPlan,
};
