const User = require("../models/User");
const Student = require("../models/Student");
const GraduationPlan = require("../models/GraduationPlan");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const { Types } = require("mongoose");

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const SEASONS = ["WINTER", "SPRING", "SUMMER"];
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

module.exports = { getMyAcceptedGraduationPlans };
