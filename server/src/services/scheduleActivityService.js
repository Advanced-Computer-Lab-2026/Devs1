const ScheduleActivity = require("../models/ScheduleActivity");
const Student = require("../models/Student");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const termLabel = (term) => (term
  ? `${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}`
  : null);

// Requirement 123: one history entry with everything the requirement lists.
const toEntry = (activity) => ({
  id: String(activity._id),
  studentId: activity.student?.studentId || "Unknown",
  studentName: activity.student?.user?.fullName || "Unknown student",
  action: activity.action,
  scheduleVersion: activity.scheduleVersion,
  academicTerm: termLabel(activity.schedule?.academicTerm),
  staff: {
    fullName: activity.staff.fullName,
    email: activity.staff.email,
    role: activity.staff.role,
  },
  occurredAt: activity.occurredAt,
  reopeningReason: activity.action === "REOPENED" ? activity.reopeningReason || "" : null,
});

const findEntries = (filter) => ScheduleActivity.find(filter)
  .populate({ path: "student", select: "studentId user", populate: { path: "user", select: "fullName" } })
  .populate({ path: "schedule", select: "academicTerm", populate: { path: "academicTerm", select: "academicYear season" } })
  .sort({ occurredAt: -1, _id: -1 })
  .lean();

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const historyFilter = async ({ search, action, occurredFrom, occurredTo } = {}) => {
  const filter = {};
  if (search?.trim()) {
    const expression = new RegExp(escapeRegex(search.trim()), "i");
    const students = await Student.find({ studentId: expression }).select("_id").lean();
    // Staff details are immutable activity snapshots, not the account's current name/email.
    filter.$or = [
      { student: { $in: students.map((student) => student._id) } },
      { "staff.fullName": expression },
      { "staff.email": expression },
    ];
  }
  if (action) filter.action = action;
  if (occurredFrom || occurredTo) {
    filter.occurredAt = {};
    if (occurredFrom) filter.occurredAt.$gte = new Date(`${occurredFrom}T00:00:00.000Z`);
    if (occurredTo) {
      const nextDay = new Date(`${occurredTo}T00:00:00.000Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      filter.occurredAt.$lt = nextDay;
    }
  }
  return filter;
};

// Requirements 123-125: search/filter recorded actions while retaining newest-first order.
const listScheduleHistory = async (filters = {}) => {
  const entries = (await findEntries(await historyFilter(filters))).map(toEntry);
  return { count: entries.length, entries };
};

// Requirement 123: the history of the student selected in the advising details.
const getStudentScheduleHistory = async (studentId, filters = {}) => {
  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "fullName").lean();
  if (!student) throw httpError(404, `No advising student with ID ${studentId} was found.`);
  const filter = await historyFilter(filters);
  const entries = (await findEntries({ ...filter, student: student._id })).map(toEntry);
  return {
    student: { studentId: student.studentId, fullName: student.user?.fullName || "Unknown student" },
    count: entries.length,
    entries,
  };
};

module.exports = { listScheduleHistory, getStudentScheduleHistory };
