const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const Course = require("../models/Course");
const StudentEvent = require("../models/StudentEvent");
const CalendarConnection = require("../models/CalendarConnection");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { cairoDateTimeToDate } = require("./calendarEvents");
const {
  pushStudentEventToGoogle,
  deleteStudentEventFromGoogle,
} = require("./calendarService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const requireStudent = async (viewer) => {
  if (viewer?.role !== "STUDENT" || !mongoose.isObjectIdOrHexString(viewer.id || "")) {
    throw httpError(403, "Only students can manage personal events.");
  }
  const user = await User.findOne({ _id: viewer.id, role: "STUDENT", accountStatus: "ACTIVE" })
    .select("_id")
    .lean();
  const student = user
    && await Student.findOne({ user: user._id, studentType: { $in: ["NORMAL", "ADVISING"] } })
      .select("_id user studentType")
      .lean();
  if (!student) throw httpError(403, "An active student account is required.");
  return student;
};

const resolveCourse = async (courseId) => {
  if (!courseId) return null;
  if (!mongoose.isObjectIdOrHexString(courseId)) {
    throw httpError(400, "Invalid course identifier.");
  }
  const course = await Course.findById(courseId).select("_id code name").lean();
  if (!course) throw httpError(404, "The selected course was not found.");
  return course;
};

const computeEventDates = (payload) => {
  if (payload.isAllDay) {
    const startAt = cairoDateTimeToDate(payload.startDate, "00:00");
    const endAt = payload.endDate
      ? cairoDateTimeToDate(payload.endDate, "23:59")
      : null;
    return { startAt, endAt };
  }
  const startAt = cairoDateTimeToDate(payload.startDate, payload.startTime);
  const endAt = payload.endTime
    ? cairoDateTimeToDate(payload.endDate || payload.startDate, payload.endTime)
    : null;
  if (endAt && endAt <= startAt) {
    throw httpError(400, "End date and time must be after the start date and time.");
  }
  return { startAt, endAt };
};

const serializeEvent = (doc) => ({
  id: String(doc._id),
  title: doc.title,
  category: doc.category,
  description: doc.description || "",
  location: doc.location || "",
  isAllDay: Boolean(doc.isAllDay),
  startDate: doc.startDate,
  startTime: doc.startTime || "",
  endDate: doc.endDate || "",
  endTime: doc.endTime || "",
  startAt: doc.startAt,
  endAt: doc.endAt || null,
  reminderMinutes: doc.reminderMinutes ?? null,
  course: doc.course && typeof doc.course === "object" && doc.course._id
    ? { id: String(doc.course._id), code: doc.course.code, name: doc.course.name }
    : null,
  syncStatus: doc.syncStatus || "NOT_SYNCED",
  syncError: doc.syncError || "",
  googleEventLink: doc.googleEventLink || "",
  lastSyncedAt: doc.lastSyncedAt || null,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const tryPushToGoogle = async (viewer, eventDoc) => {
  try {
    const syncResult = await pushStudentEventToGoogle(viewer, eventDoc);
    if (!syncResult.synced) {
      return {
        syncAttempted: false,
        calendarConnected: false,
      };
    }
    eventDoc.googleCalendarId = syncResult.calendarId;
    eventDoc.googleEventId = syncResult.googleEventId;
    eventDoc.googleEventLink = syncResult.googleEventLink || eventDoc.googleEventLink || "";
    eventDoc.syncStatus = "SYNCED";
    eventDoc.syncError = "";
    eventDoc.lastSyncedAt = syncResult.syncedAt;
    await eventDoc.save();
    return { syncAttempted: true, calendarConnected: true, synced: true };
  } catch (error) {
    eventDoc.syncStatus = "FAILED";
    eventDoc.syncError = String(error.message || "Google Calendar sync failed.").slice(0, 300);
    await eventDoc.save();
    return { syncAttempted: true, calendarConnected: true, synced: false, error: eventDoc.syncError };
  }
};

const listMyEvents = async (viewer, query = {}) => {
  const student = await requireStudent(viewer);
  const filter = { student: student._id };

  if (query.category && query.category !== "ALL") {
    filter.category = query.category;
  }
  if (query.upcoming) {
    const now = new Date();
    filter.$or = [
      { startAt: { $gte: new Date(now.getTime() - 24 * 3600000) }, isAllDay: true },
      { startAt: { $gte: now } },
      { endAt: { $gte: now } },
    ];
  } else if (query.from || query.to) {
    filter.startAt = {};
    if (query.from) filter.startAt.$gte = cairoDateTimeToDate(query.from, "00:00");
    if (query.to) filter.startAt.$lte = cairoDateTimeToDate(query.to, "23:59");
  }

  const [events, connection] = await Promise.all([
    StudentEvent.find(filter)
      .populate("course", "code name")
      .sort({ startAt: 1, createdAt: 1 })
      .lean(),
    CalendarConnection.findOne({ user: viewer.id, provider: "GOOGLE" })
      .select("status")
      .lean(),
  ]);

  return {
    events: events.map(serializeEvent),
    calendarStatus: connection?.status || "DISCONNECTED",
  };
};

const createMyEvent = async (viewer, payload) => {
  const student = await requireStudent(viewer);
  const [course, activeTerm] = await Promise.all([
    resolveCourse(payload.courseId),
    getCurrentActiveAcademicTerm().catch(() => null),
  ]);
  const { startAt, endAt } = computeEventDates(payload);

  const created = await StudentEvent.create({
    student: student._id,
    user: viewer.id,
    academicTerm: activeTerm?._id || null,
    course: course?._id || null,
    title: payload.title,
    category: payload.category,
    description: payload.description || "",
    location: payload.location || "",
    isAllDay: Boolean(payload.isAllDay),
    startDate: payload.startDate,
    startTime: payload.isAllDay ? "" : payload.startTime,
    endDate: payload.endDate || "",
    endTime: payload.isAllDay ? "" : (payload.endTime || ""),
    startAt,
    endAt,
    reminderMinutes: payload.reminderMinutes ?? null,
    syncStatus: "NOT_SYNCED",
  });

  await created.populate("course", "code name");
  const googleResult = await tryPushToGoogle(viewer, created);

  return {
    event: serializeEvent(created),
    googleSync: googleResult,
    message: googleResult.synced
      ? "Event saved and added to Google Calendar."
      : googleResult.syncAttempted
        ? "Event saved, but Google Calendar could not be updated automatically. You can retry sync from the event card."
        : "Event saved.",
  };
};

const updateMyEvent = async (viewer, eventId, payload) => {
  const student = await requireStudent(viewer);
  if (!mongoose.isObjectIdOrHexString(eventId)) throw httpError(400, "Invalid event identifier.");
  const existing = await StudentEvent.findOne({ _id: eventId, student: student._id });
  if (!existing) throw httpError(404, "Event not found.");

  const course = await resolveCourse(payload.courseId);
  const { startAt, endAt } = computeEventDates(payload);

  existing.course = course?._id || null;
  existing.title = payload.title;
  existing.category = payload.category;
  existing.description = payload.description || "";
  existing.location = payload.location || "";
  existing.isAllDay = Boolean(payload.isAllDay);
  existing.startDate = payload.startDate;
  existing.startTime = payload.isAllDay ? "" : payload.startTime;
  existing.endDate = payload.endDate || "";
  existing.endTime = payload.isAllDay ? "" : (payload.endTime || "");
  existing.startAt = startAt;
  existing.endAt = endAt;
  existing.reminderMinutes = payload.reminderMinutes ?? null;

  await existing.save();
  await existing.populate("course", "code name");
  const googleResult = await tryPushToGoogle(viewer, existing);

  return {
    event: serializeEvent(existing),
    googleSync: googleResult,
    message: googleResult.synced
      ? "Event updated in dashboard and Google Calendar."
      : googleResult.syncAttempted
        ? "Event updated, but Google Calendar sync failed. You can retry sync from the event card."
        : "Event updated.",
  };
};

const deleteMyEvent = async (viewer, eventId) => {
  const student = await requireStudent(viewer);
  if (!mongoose.isObjectIdOrHexString(eventId)) throw httpError(400, "Invalid event identifier.");
  const existing = await StudentEvent.findOne({ _id: eventId, student: student._id });
  if (!existing) throw httpError(404, "Event not found.");

  let googleRemoved = false;
  let googleWarning = "";
  if (existing.googleEventId) {
    try {
      const removal = await deleteStudentEventFromGoogle(viewer, existing);
      googleRemoved = Boolean(removal?.removed);
    } catch (error) {
      googleWarning = error.message || "Could not remove the copy from Google Calendar.";
    }
  }

  await StudentEvent.deleteOne({ _id: existing._id, student: student._id });

  return {
    deletedId: String(existing._id),
    googleRemoved,
    message: googleRemoved
      ? "Event deleted from dashboard and Google Calendar."
      : googleWarning
        ? `Event deleted from dashboard. ${googleWarning}`
        : "Event deleted.",
  };
};

const syncMyEvent = async (viewer, eventId) => {
  const student = await requireStudent(viewer);
  if (!mongoose.isObjectIdOrHexString(eventId)) throw httpError(400, "Invalid event identifier.");
  const existing = await StudentEvent.findOne({ _id: eventId, student: student._id })
    .populate("course", "code name");
  if (!existing) throw httpError(404, "Event not found.");

  const googleResult = await tryPushToGoogle(viewer, existing);
  if (!googleResult.calendarConnected) {
    throw httpError(409, "Connect Google Calendar first to synchronize this event.");
  }
  if (!googleResult.synced) {
    throw httpError(502, googleResult.error || "Unable to add this event to Google Calendar.");
  }

  return {
    event: serializeEvent(existing),
    message: "Event synchronized with Google Calendar.",
  };
};

module.exports = {
  listMyEvents,
  createMyEvent,
  updateMyEvent,
  deleteMyEvent,
  syncMyEvent,
};
