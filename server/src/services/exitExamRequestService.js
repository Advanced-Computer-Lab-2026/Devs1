const User = require("../models/User");
const Student = require("../models/Student");
const ExitExamRequest = require("../models/ExitExamRequest");
const Course = require("../models/Course");
const { Types } = require("mongoose");

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const STATUSES = ["PENDING", "APPROVED", "REJECTED"];
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const referenceId = (value) => {
  const id = value instanceof Types.ObjectId ? value.toHexString() : value;
  return typeof id === "string" && OBJECT_ID_PATTERN.test(id) ? id.toLowerCase() : null;
};
const requestDate = (value) => {
  const date = value instanceof Date ? value : typeof value === "string" && value.trim() ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

// Requirement 115: resolve ownership from the current persisted account and
// profile, including when an old token still claims advising-student access.
const requireAdvisingStudent = async (viewer) => {
  if (viewer?.role !== "STUDENT" || !referenceId(viewer.id)) {
    throw httpError(403, "Exit-exam requests are available to advising students only.");
  }
  const user = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Student account is required.");
  }
  const student = await Student.findOne({ user: user._id }).select("_id studentType").lean();
  if (!student) throw httpError(404, "No student profile is linked to this account.");
  if (student.studentType !== "ADVISING") {
    throw httpError(403, "Exit-exam requests are available to advising students only.");
  }
  return student;
};

const paginationFor = (options) => {
  if (!options || typeof options !== "object" || Array.isArray(options) ||
      Object.keys(options).some((key) => !["page", "limit"].includes(key))) {
    throw httpError(400, "Only exit-exam request page and limit parameters are supported.");
  }
  const page = Object.hasOwn(options, "page") ? options.page : 1;
  const limit = Object.hasOwn(options, "limit") ? options.limit : 10;
  if (!Number.isInteger(page) || page < 1 || page > 1000000 ||
      !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw httpError(400, "A valid page and a limit between 1 and 50 are required.");
  }
  return { page, limit };
};

const getMyExitExamRequests = async (viewer, options = {}) => {
  const student = await requireAdvisingStudent(viewer);
  const { page, limit } = paginationFor(options);
  const filter = { student: student._id };
  // Requirement 115: page IDs and count share one input set while submissions
  // arrive. Keep full responses outside the facet's combined result limit.
  let snapshot;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const [selection] = await ExitExamRequest.aggregate([
      { $match: filter },
      { $project: { _id: 1, submittedAt: 1 } },
      { $facet: {
        rows: [{ $sort: { submittedAt: -1, _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: "count" }],
      } },
    ]);
    const ids = (selection?.rows || []).map((row) => row._id);
    const selected = ids.length ? await ExitExamRequest.find({ ...filter, _id: { $in: ids } })
      .select("status failedCourse responseNote submittedAt decidedAt").lean() : [];
    // Retry an external deletion/ownership change without disclosing another
    // student's request or returning a contradictory page.
    if (selected.length !== ids.length) continue;
    const byId = new Map(selected.map((request) => [String(request._id), request]));
    snapshot = { requests: ids.map((id) => byId.get(String(id))), total: selection?.total?.[0]?.count || 0 };
    break;
  }
  if (!snapshot) throw httpError(409, "Your exit-exam requests changed while loading. Refresh to see the latest requests.");
  const { requests, total } = snapshot;
  const courseIds = [...new Set(requests.map((request) => referenceId(request.failedCourse)).filter(Boolean))];
  const courses = courseIds.length ? await Course.find({ _id: { $in: courseIds } }).select("code name").lean() : [];
  const courseById = new Map(courses.map((course) => [String(course._id), course]));

  // Requirement 115: a missing legacy course or decision date must not hide
  // the request's recorded status/response. Submission and decisions belong to
  // requirements 108/109; this reader adds no eligibility or metadata gate.
  return {
    requests: requests.map((request) => {
      const courseId = referenceId(request.failedCourse);
      const course = courseById.get(courseId);
      return {
        id: String(request._id),
        status: STATUSES.includes(request.status) ? request.status : null,
        course: course && typeof course.code === "string" && course.code.trim() &&
          typeof course.name === "string" && course.name.trim()
          ? { id: courseId, code: course.code, name: course.name } : null,
        responseNote: typeof request.responseNote === "string" ? request.responseNote : "",
        submittedAt: requestDate(request.submittedAt),
        decidedAt: requestDate(request.decidedAt),
      };
    }),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

module.exports = { getMyExitExamRequests };
