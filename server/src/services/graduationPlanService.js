const User = require("../models/User");
const Student = require("../models/Student");
const GraduationPlan = require("../models/GraduationPlan");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const ExitExamRequest = require("../models/ExitExamRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getAcademicHistory } = require("./academicHistoryService");
const { Types } = require("mongoose");
const { notifyAffectedUsers, notifyCoordinatorsOnGraduationPlanSubmission,
  notifyStudentOnGraduationPlanDecision, notifyCoordinatorsOnExitExamRequest } = require("./notificationService");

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
    Student.findOne({ studentId, studentType: "ADVISING" }).select("_id studentId currentSemester major").lean(),
  ]);
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  if (!student) throw httpError(404, `No advising student with ID ${studentId} was found.`);
  const assignedAdvisor = await AdvisorAssignment.exists({
    student: student._id, advisor: advisor._id, status: "ACTIVE",
  });
  if (!Number.isFinite(Number(student.currentSemester)) || Number(student.currentSemester) < 8) {
    throw httpError(409, "Graduation plans can only be created for advising students in semester 8 or later.");
  }
  return { advisor, student, isAssigned: Boolean(assignedAdvisor) };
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

// The semester number each planned term's credit-hour limit is based on. The
// first Winter/Spring term is the student's current semester and every later
// Winter/Spring term advances it by one. A Summer term never advances the
// semester number: it is not a semester of the study plan.
// ASSUMPTION (E104 "standard or separately approved credit-hour limit"): the
// specification gives Summer no allowance of its own, so a Summer term uses
// the student's standard allowance for the semester progression reached so far
// (the latest preceding Winter/Spring term, or the current semester when the
// plan starts with Summer). Approved extra hours still raise it as for any term.
const semestersForTerms = (terms, currentSemester) => {
  let regularTermsSeen = 0;
  return terms.map((term) => {
    if (term.season === "SUMMER") {
      return currentSemester + Math.max(regularTermsSeen - 1, 0);
    }
    const semester = currentSemester + regularTermsSeen;
    regularTermsSeen += 1;
    return semester;
  });
};

const completesWithinOneYear = (submittedAt, terms) => {
  if (!submittedAt || !terms.length || terms.some((term) => !(term.termEndDate instanceof Date) || !Number.isFinite(term.termEndDate.getTime()))) return false;
  const deadline = new Date(submittedAt);
  deadline.setUTCFullYear(deadline.getUTCFullYear() + 1);
  return terms.every((term) => term.termEndDate <= deadline);
};

const getGraduationPlanBuilder = async (viewer, studentId) => {
  const { advisor, student, isAssigned } = await resolveAdvisorAndStudent(viewer, studentId);
  const [history, terms] = await Promise.all([
    getAcademicHistory(viewer, studentId),
    futureTermsFor(),
  ]);
  const remainingIds = history.remainingCourses.map((course) => course.courseId);
  const [prerequisiteRecords, draft, exitExamRequests, remainingCourseDocs, publishedOfferings] = await Promise.all([
    // For graduation planning, current-semester courses are assumed passed so
    // their dependents can be placed in the next available terms.
    AcademicRecord.find({ student: student._id, status: { $in: ["COMPLETED", "CURRENT"] } }).select("course").lean(),
    GraduationPlan.findOne(isAssigned
      ? { student: student._id, createdByAdvisor: advisor._id, status: "DRAFT" }
      : { student: student._id, status: { $in: ["SUBMITTED", "ACCEPTED", "EXIT_EXAM_APPROVED"] } })
      .sort({ updatedAt: -1 }).lean(),
    ExitExamRequest.find({ student: student._id, status: { $in: ["PENDING", "APPROVED"] } }).select("_id failedCourse status").lean(),
    remainingIds.length ? Course.find({ _id: { $in: remainingIds } }).populate("prerequisites", "code name")
      .select("prerequisites").lean() : [],
    terms.length && remainingIds.length ? CourseOffering.find({
      academicTerm: { $in: terms.map((term) => term._id) },
      course: { $in: remainingIds },
      publicationStatus: "PUBLISHED",
      "eligibleGroups.major": student.major,
    }).select("academicTerm course").lean() : [],
  ]);
  const publishedCourseIdsByTerm = new Map(terms.map((term) => [String(term._id), new Set()]));
  for (const offering of publishedOfferings) {
    publishedCourseIdsByTerm.get(String(offering.academicTerm))?.add(String(offering.course));
  }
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
  const satisfiedPrerequisiteIds = new Set(prerequisiteRecords.map((record) => String(record.course)));
  const prerequisiteByCourseId = new Map(remainingCourseDocs.map((course) => [String(course._id),
    (course.prerequisites || []).filter(Boolean).map((prerequisite) => ({
      courseId: String(prerequisite._id),
      code: prerequisite.code,
      name: prerequisite.name,
      completed: satisfiedPrerequisiteIds.has(String(prerequisite._id)),
      isRemaining: courseIds.has(String(prerequisite._id)),
    })),
  ]));
  const termSemesters = semestersForTerms(terms, student.currentSemester);
  const termRows = terms.map((term, index) => ({
    id: String(term._id), academicYear: term.academicYear, season: term.season,
    availableCourseIds: [...(publishedCourseIdsByTerm.get(String(term._id)) || [])],
    ...creditLimitFor(termSemesters[index], probation, approvedLimitsByTerm.get(String(term._id)) || []),
  }));
  const plans = (draft?.terms || []).map((term) => ({
    academicTerm: String(term.academicTerm),
    courses: (term.courses || []).map((item) => ({ courseId: String(item.course), viaExitExam: Boolean(item.viaExitExam) })),
  }));
  return {
    student: history.student,
    canEdit: isAssigned,
    terms: termRows,
    remainingCourses: history.remainingCourses.map((course) => ({
      ...course,
      prerequisites: prerequisiteByCourseId.get(course.courseId) || [],
    })),
    exitExamRequests: exitExamRequests.map((request) => ({
      requestId: String(request._id), courseId: String(request.failedCourse), status: request.status,
    })),
    plan: draft ? { id: String(draft._id), status: draft.status, responseNote: draft.responseNote || "", terms: plans } : null,
  };
};

const createAdvisorExitExamRequest = async (viewer, studentId, body) => {
  const { advisor, student, isAssigned } = await resolveAdvisorAndStudent(viewer, studentId);
  if (!isAssigned) throw httpError(403, "You can only update plans for students assigned to you.");
  const history = await getAcademicHistory(viewer, studentId);
  const failed = history.remainingCourses.filter((course) => course.status === "FAILED");
  const candidate = failed.find((course) => course.courseId === body.courseId.toLowerCase());
  if (failed.length !== 1 || !candidate) {
    throw httpError(409, "An exit-exam request requires exactly one remaining failed course.");
  }
  const course = await Course.findById(body.courseId).select("code").lean();
  if (!course) throw httpError(404, "The failed course was not found.");
  const existing = await ExitExamRequest.findOne({ student: student._id, failedCourse: course._id, status: { $in: ["PENDING", "APPROVED"] } }).select("_id status").lean();
  if (existing) throw httpError(409, `An ${existing.status.toLowerCase()} exit-exam request already exists for this course.`);
  const request = await ExitExamRequest.create({ student: student._id, advisor: advisor._id, failedCourse: course._id, reason: body.reason.trim(), status: "PENDING" });
  try {
    await notifyCoordinatorsOnExitExamRequest({ studentId: student.studentId, studentName: history.student.fullName, courseCode: course.code, requestId: request._id });
  } catch (error) { console.error("Failed to notify Coordinators of exit-exam request:", error); }
  return { message: "Exit-exam request submitted. Include it in the submitted graduation plan for Coordinator review.", request: { id: String(request._id), courseId: String(course._id), courseCode: course.code, status: request.status } };
};

const saveGraduationPlan = async (viewer, studentId, body) => {
  const { advisor, student, isAssigned } = await resolveAdvisorAndStudent(viewer, studentId);
  if (!isAssigned) throw httpError(403, "You can only update plans for students assigned to you.");
  const workspace = await getGraduationPlanBuilder(viewer, studentId);
  const termsById = new Map(workspace.terms.map((term) => [term.id, term]));
  const coursesById = new Map(workspace.remainingCourses.map((course) => [course.courseId, course]));
  const availableExams = new Map((workspace.exitExamRequests || []).map((exam) => [exam.courseId, exam]));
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
      const examRequest = availableExams.get(courseId);
      if (entry.viaExitExam && !examRequest) {
        throw httpError(400, `${course.code} has no pending or approved exit-exam request.`);
      }
      if (entry.viaExitExam && course.status !== "FAILED") {
        throw httpError(400, "An exit exam can only replace a failed course.");
      }
      if (!entry.viaExitExam && !term.availableCourseIds.includes(courseId)) {
        throw httpError(409, `${course.code} has no published offering for ${term.season.toLowerCase()} ${term.academicYear} that is available to ${student.major}.`);
      }
      if (!entry.viaExitExam && term.season !== "SUMMER" && course.offeringSeasons.length && !course.offeringSeasons.includes(term.season)) {
        throw httpError(409, `${course.code} is not offered in ${term.season.toLowerCase()}.`);
      }
      assignments.set(courseId, { termIndex: workspace.terms.findIndex((candidate) => candidate.id === termId), viaExitExam: entry.viaExitExam });
      const creditHours = entry.viaExitExam ? 0 : course.creditHours;
      totalCreditHours += creditHours;
      courses.push({ course: courseId, academicTerm: termId, creditHours,
        viaExitExam: Boolean(entry.viaExitExam), ...(entry.viaExitExam ? { exitExamRequest: examRequest.requestId } : {}) });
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
    if (unassigned.length > 1 || unassigned.some((course) => !availableExams.has(course.courseId))) {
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
        viaExitExam: true, exitExamRequest: availableExams.get(course.courseId).requestId });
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
  if (body.action === "SUBMIT") {
    try {
      await notifyCoordinatorsOnGraduationPlanSubmission({ studentId: student.studentId, planId: plan._id });
      const recipient = await Student.findById(student._id).select("user").lean();
      await notifyAffectedUsers({ actorUserId: viewer.id, recipientUserIds: [recipient?.user],
        type: "GRADUATION_PLAN_SUBMITTED_STUDENT", title: "Graduation plan submitted",
        message: "Your graduation plan was submitted for coordinator review.",
        relatedEntity: { entityType: "GraduationPlan", entityId: plan._id } });
    } catch (error) { console.error("Failed to announce graduation plan submission:", error); }
  }
  return { id: String(plan._id), status: plan.status, message: body.action === "SUBMIT" ? "Graduation plan submitted." : "Graduation plan saved as a private draft." };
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
  const eligibleStudentIds = students.map((student) => student._id);
  const [drafts, plans] = await Promise.all([
    eligibleStudentIds.length ? GraduationPlan.find({ createdByAdvisor: advisor._id, student: { $in: eligibleStudentIds }, status: "DRAFT" })
      .select("_id student updatedAt createdAt").sort({ updatedAt: -1, _id: -1 }).lean() : [],
    eligibleStudentIds.length ? GraduationPlan.find({ createdByAdvisor: advisor._id, student: { $in: eligibleStudentIds }, status: { $ne: "DRAFT" } })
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
  // Coordinators can review submitted plans and retain visibility of decided
  // plan history. Private drafts remain available only to their Advisor.
  const query = { status: { $in: ["SUBMITTED", "ACCEPTED", "REJECTED", "EXIT_EXAM_APPROVED"] } };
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
    GraduationPlan.distinct("createdByAdvisor", { status: query.status }),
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

const getCoordinatorGraduationPlan = async (planId) => {
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const plan = await GraduationPlan.findOne({ _id: planId, status: { $in: ["SUBMITTED", "ACCEPTED", "REJECTED", "EXIT_EXAM_APPROVED"] } })
    .select("student createdByAdvisor status terms responseNote submittedAt decidedAt createdAt")
    .populate({ path: "student", select: "studentId major user", populate: { path: "user", select: "fullName" } })
    .populate({ path: "createdByAdvisor", select: "user", populate: { path: "user", select: "fullName email" } })
    .lean();
  if (!plan) throw httpError(404, "Submitted graduation plan not found.");
  const courseIds = new Set();
  const termIds = new Set();
  const exitExamRequestIds = new Set();
  for (const term of Array.isArray(plan.terms) ? plan.terms : []) {
    const termId = referenceId(term?.academicTerm);
    if (termId) termIds.add(termId);
    for (const item of Array.isArray(term?.courses) ? term.courses : []) {
      const courseId = referenceId(item?.course);
      if (courseId) courseIds.add(courseId);
      const requestId = item?.viaExitExam ? referenceId(item?.exitExamRequest) : null;
      if (requestId) exitExamRequestIds.add(requestId);
    }
  }
  const [courses, terms, exitExamRequests] = await Promise.all([
    courseIds.size ? Course.find({ _id: { $in: [...courseIds] } }).select("code name").lean() : [],
    termIds.size ? AcademicTerm.find({ _id: { $in: [...termIds] } }).select("academicYear season termEndDate").lean() : [],
    exitExamRequestIds.size ? ExitExamRequest.find({ _id: { $in: [...exitExamRequestIds] } }).select("status reason responseNote").lean() : [],
  ]);
  const requestById = new Map(exitExamRequests.map((request) => [String(request._id), request]));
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
    completionWithinOneYear: completesWithinOneYear(plan.submittedAt || plan.createdAt, terms),
    ...(() => {
      const summary = planSummary(plan, new Map(courses.map((course) => [String(course._id), course])),
        new Map(terms.map((term) => [String(term._id), term])));
      if (summary.detailsAvailable) {
        summary.terms = summary.terms.map((term, index) => ({
          ...term,
          courses: term.courses.map((course, courseIndex) => {
            const source = plan.terms[index]?.courses?.[courseIndex];
            const requestId = referenceId(source?.exitExamRequest);
            const request = requestId ? requestById.get(requestId) : null;
            return request ? { ...course, exitExamRequestId: requestId, exitExamStatus: request.status,
              exitExamReason: request.reason || "", exitExamResponseNote: request.responseNote || "" } : course;
          }),
        }));
      }
      return summary;
    })(),
  };
};

const decideCoordinatorGraduationPlan = async (viewer, planId, decision) => {
  if (viewer?.role !== "COORDINATOR" || !referenceId(viewer.id)) {
    throw httpError(403, "Only Coordinators can decide graduation plans.");
  }
  const coordinator = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!coordinator || coordinator.role !== "COORDINATOR" || coordinator.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Coordinator account is required.");
  }
  if (!referenceId(planId)) throw httpError(400, "A valid graduation plan identifier is required.");
  const submittedPlan = await GraduationPlan.findOne({ _id: planId, status: "SUBMITTED" }).select("terms").lean();
  if (!submittedPlan) {
    const exists = await GraduationPlan.exists({ _id: planId });
    if (!exists) throw httpError(404, "Submitted graduation plan not found.");
    throw httpError(409, "This graduation plan is no longer awaiting a Coordinator decision.");
  }
  if (decision.status === "ACCEPTED") {
    const exitExamCourses = (submittedPlan.terms || []).flatMap((term) =>
      (term.courses || []).filter((course) => course.viaExitExam === true)
    );
    const requestIds = exitExamCourses.map((course) => referenceId(course.exitExamRequest));
    if (requestIds.some((requestId) => !requestId)) {
      throw httpError(409, "A graduation plan cannot be accepted when an exit-exam course has no linked request.");
    }
    if (requestIds.length) {
      const requests = await ExitExamRequest.find({ _id: { $in: requestIds } }).select("status").lean();
      if (requests.length !== requestIds.length || requests.some((request) => request.status !== "APPROVED")) {
        throw httpError(409, "Every exit-exam request in the plan must be approved before accepting the plan.");
      }
    }
  }
  const nextStatus = decision.status === "REJECTED" ? "DRAFT" : "ACCEPTED";
  const update = {
    $set: {
      status: nextStatus,
      responseNote: decision.responseNote.trim(),
      decidedAt: new Date(),
      decidedBy: coordinator._id,
    },
    ...(decision.status === "REJECTED" ? { $inc: { rejectionCount: 1 } } : {}),
  };
  const saved = await GraduationPlan.findOneAndUpdate(
    { _id: planId, status: "SUBMITTED" }, update, { new: true, runValidators: true }
  ).select("_id status").lean();
  if (!saved) {
    const exists = await GraduationPlan.exists({ _id: planId });
    if (!exists) throw httpError(404, "Submitted graduation plan not found.");
    throw httpError(409, "This graduation plan is no longer awaiting a Coordinator decision.");
  }
  try {
    const plan = await GraduationPlan.findById(saved._id).select("student createdByAdvisor").lean();
    const advisor = plan ? await Advisor.findById(plan.createdByAdvisor).select("user").lean() : null;
    if (plan) await notifyStudentOnGraduationPlanDecision({ studentObjectId: plan.student,
      planId: saved._id, status: decision.status, responseNote: decision.responseNote.trim() });
    await notifyAffectedUsers({ actorUserId: viewer.id, recipientUserIds: [advisor?.user],
      type: "GRADUATION_PLAN_DECIDED_ADVISOR", title: "Graduation plan decision",
      message: `A graduation plan you submitted was ${decision.status.toLowerCase()}. ${decision.responseNote.trim()}`,
      relatedEntity: { entityType: "GraduationPlan", entityId: saved._id } });
  } catch (error) { console.error("Failed to announce graduation plan decision:", error); }
  return {
    id: String(saved._id),
    status: saved.status,
    message: decision.status === "REJECTED"
      ? "Plan rejected and returned to the Advisor as a private draft."
      : "Graduation plan accepted.",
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
  const assignment = await AdvisorAssignment.exists({ student: plan.student, advisor: advisor._id, status: "ACTIVE" });
  if (!assignment) throw httpError(403, "You can only update plans for students assigned to you.");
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
  // An approved exit exam that was the plan's only requirement is stored as
  // EXIT_EXAM_APPROVED and must be shown as an exam, not as an empty plan.
  const examPlans = await GraduationPlan.find({ student: student._id, status: "EXIT_EXAM_APPROVED" })
    .select("terms").lean();
  const examCourseIds = new Set();
  const examRequestIds = new Set();
  for (const examPlan of examPlans) for (const term of examPlan.terms || []) {
    for (const item of term.courses || []) if (item.viaExitExam) {
      const courseId = referenceId(item.course);
      const requestId = referenceId(item.exitExamRequest);
      if (courseId) examCourseIds.add(courseId);
      if (requestId) examRequestIds.add(requestId);
    }
  }
  const [examCourses, examRequests] = await Promise.all([
    examCourseIds.size ? Course.find({ _id: { $in: [...examCourseIds] } }).select("code name").lean() : [],
    examRequestIds.size ? ExitExamRequest.find({ _id: { $in: [...examRequestIds] }, student: student._id, status: "APPROVED" })
      .select("_id failedCourse decidedAt responseNote").populate("failedCourse", "code name").lean() : [],
  ]);
  const examsById = new Map(examRequests.map((request) => [String(request._id), request]));
  const examCourseById = new Map(examCourses.map((course) => [String(course._id), course]));
  const exitExams = [];
  for (const examPlan of examPlans) for (const term of examPlan.terms || []) {
    for (const item of term.courses || []) {
      if (!item.viaExitExam) continue;
      const requestId = referenceId(item.exitExamRequest);
      const request = requestId ? examsById.get(requestId) : null;
      const courseId = referenceId(item.course);
      const course = courseId ? examCourseById.get(courseId) : null;
      if (request && course) exitExams.push({ id: requestId, courseCode: course.code, courseName: course.name,
        decidedAt: acceptanceDate(request.decidedAt), coordinatorNote: request.responseNote || "" });
    }
  }
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  const termById = new Map(terms.map((term) => [String(term._id), term]));
  return {
    plans: plans.map((plan) => planSummary(plan, courseById, termById)),
    exitExams,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

module.exports = {
  createAdvisorExitExamRequest,
  getMyAcceptedGraduationPlans,
  getGraduationPlanBuilder,
  saveGraduationPlan,
  getMyAdvisorGraduationPlans,
  getMyAdvisorSubmittedPlan,
  getCoordinatorGraduationPlans,
  getCoordinatorGraduationPlan,
  decideCoordinatorGraduationPlan,
  deleteMyDraftGraduationPlan,
  // Exported for unit tests of the Summer credit-limit progression.
  semestersForTerms,
};
