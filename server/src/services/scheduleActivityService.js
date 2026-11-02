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

// Requirement 123: the global history of every advising student, newest first.
const listScheduleHistory = async () => {
  const entries = (await findEntries({})).map(toEntry);
  return { count: entries.length, entries };
};

// Requirement 123: the history of the student selected in the advising details.
const getStudentScheduleHistory = async (studentId) => {
  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "fullName").lean();
  if (!student) throw httpError(404, `No advising student with ID ${studentId} was found.`);
  const entries = (await findEntries({ student: student._id })).map(toEntry);
  return {
    student: { studentId: student.studentId, fullName: student.user?.fullName || "Unknown student" },
    count: entries.length,
    entries,
  };
};

module.exports = { listScheduleHistory, getStudentScheduleHistory };
