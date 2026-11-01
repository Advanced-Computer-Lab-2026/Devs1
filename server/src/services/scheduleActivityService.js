const mongoose = require("mongoose");
const ScheduleActivity = require("../models/ScheduleActivity");
const Student = require("../models/Student");

class ScheduleActivityError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ScheduleActivityError";
    this.status = status;
  }
}

const escapeRegex = (string) =>
  String(string).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const escapeCsvCell = (value) => {
  if (value === null || value === undefined) return "";
  const stringValue = String(value);
  if (/[",\n\r]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
};

const buildActivityFilter = async ({ action, from, to, search, studentId }) => {
  const filter = {};

  if (action) {
    const normalizedAction = String(action).trim().toUpperCase();
    if (["PROCESSED", "REOPENED"].includes(normalizedAction)) {
      filter.action = normalizedAction;
    }
  }

  if (from || to) {
    filter.occurredAt = {};
    if (from) {
      const fromDate = new Date(`${from}T00:00:00.000Z`);
      if (!Number.isNaN(fromDate.getTime())) {
        filter.occurredAt.$gte = fromDate;
      }
    }
    if (to) {
      const toDate = new Date(`${to}T23:59:59.999Z`);
      if (!Number.isNaN(toDate.getTime())) {
        filter.occurredAt.$lte = toDate;
      }
    }
  }

  // If filtered by a specific student (e.g. from an advising student's details page)
  if (studentId) {
    const studentDoc = await Student.findOne({
      $or: [
        ...(mongoose.Types.ObjectId.isValid(studentId) ? [{ _id: studentId }] : []),
        { studentId: String(studentId).trim() },
      ],
    }).select("_id").lean();

    if (!studentDoc) {
      return { _id: null }; // match nothing
    }
    filter.student = studentDoc._id;
  }

  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) {
    const searchRegex = new RegExp(escapeRegex(trimmedSearch), "i");

    const matchingStudents = await Student.find({
      studentId: searchRegex,
    })
      .select("_id")
      .lean();

    const studentIds = matchingStudents.map((s) => s._id);

    const searchConditions = [
      { "staff.fullName": searchRegex },
      { "staff.email": searchRegex },
    ];

    if (studentIds.length > 0) {
      searchConditions.push({ student: { $in: studentIds } });
    }

    if (filter.student) {
      filter.$and = [{ student: filter.student }, { $or: searchConditions }];
      delete filter.student;
    } else {
      filter.$or = searchConditions;
    }
  }

  return filter;
};

const listScheduleActivities = async (params = {}) => {
  const filter = await buildActivityFilter(params);

  const rawActivities = await ScheduleActivity.find(filter)
    .populate({
      path: "student",
      select: "studentId major currentSemester user",
      populate: {
        path: "user",
        select: "fullName email",
      },
    })
    .sort({ occurredAt: -1, createdAt: -1 })
    .lean();

  const activities = rawActivities.map((act) => ({
    id: String(act._id),
    student: {
      id: String(act.student?._id || ""),
      studentId: act.student?.studentId || "N/A",
      fullName: act.student?.user?.fullName || "Unknown Student",
      email: act.student?.user?.email || "",
      major: act.student?.major || "",
      currentSemester: act.student?.currentSemester,
    },
    action: act.action,
    scheduleVersion: act.scheduleVersion,
    staff: {
      id: String(act.staff?.user || ""),
      fullName: act.staff?.fullName || "Staff Member",
      email: act.staff?.email || "",
      role: act.staff?.role || "",
    },
    reopeningReason: act.reopeningReason || "",
    occurredAt: act.occurredAt,
  }));

  return {
    count: activities.length,
    activities,
  };
};

const generateScheduleActivitiesCsv = (activities) => {
  const headers = [
    "Student ID",
    "Action",
    "Schedule Version",
    "Staff Member Name",
    "Staff Member Email",
    "Staff Member Role",
    "Date and Time",
    "Reopening Reason",
  ];

  const rows = activities.map((act) => {
    const studentId = act.student?.studentId || "N/A";
    const action = act.action || "";
    const scheduleVersion = act.scheduleVersion || "";
    const staffName = act.staff?.fullName || "";
    const staffEmail = act.staff?.email || "";
    const staffRole = act.staff?.role || "";
    const dateTime = act.occurredAt ? new Date(act.occurredAt).toISOString() : "";
    const reopeningReason = act.reopeningReason || "";

    return [
      escapeCsvCell(studentId),
      escapeCsvCell(action),
      escapeCsvCell(scheduleVersion),
      escapeCsvCell(staffName),
      escapeCsvCell(staffEmail),
      escapeCsvCell(staffRole),
      escapeCsvCell(dateTime),
      escapeCsvCell(reopeningReason),
    ].join(",");
  });

  return [headers.join(","), ...rows].join("\r\n");
};

const exportScheduleActivitiesCsv = async (params = {}) => {
  const { activities } = await listScheduleActivities(params);
  const csv = generateScheduleActivitiesCsv(activities);
  return {
    csv,
    count: activities.length,
  };
};

const recordScheduleActivity = async ({
  student,
  schedule,
  action,
  scheduleVersion,
  staff,
  reopeningReason,
  occurredAt = new Date(),
}) => {
  if (!student || !schedule || !action || !scheduleVersion || !staff) {
    throw new ScheduleActivityError(
      "Missing required activity log parameters.",
      400
    );
  }

  return ScheduleActivity.create({
    student,
    schedule,
    action,
    scheduleVersion,
    staff: {
      user: staff._id || staff.user || staff.id,
      fullName: staff.fullName,
      email: staff.email,
      role: staff.role,
    },
    reopeningReason: action === "REOPENED" ? reopeningReason : undefined,
    occurredAt,
  });
};

module.exports = {
  ScheduleActivityError,
  listScheduleActivities,
  generateScheduleActivitiesCsv,
  exportScheduleActivitiesCsv,
  recordScheduleActivity,
  buildActivityFilter,
};
