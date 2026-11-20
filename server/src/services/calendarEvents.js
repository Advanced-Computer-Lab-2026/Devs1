const { formatTime } = require("../utils/timeFormat");
const { hash, httpError } = require("./calendarSecurity");
const TIME_ZONE = "Africa/Cairo";
const DAY = 86400000;
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const dateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const calendarDate = (date) => {
  const parts = Object.fromEntries(dateFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

// Recurrence COUNT bounds local teaching dates without freezing Cairo's DST offset.
const buildCalendarEvents = (schedule, term, offerings, userId) => {
  if (!term.teachingStartDate || !term.teachingEndDate) {
    throw httpError(409, "The academic term needs valid teaching dates before calendar synchronization.");
  }
  const start = new Date(term.teachingStartDate);
  const end = new Date(term.teachingEndDate);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
    throw httpError(409, "The academic term needs valid teaching dates before calendar synchronization.");
  }
  const firstDay = new Date(`${calendarDate(start)}T00:00:00Z`);
  const lastDay = new Date(`${calendarDate(end)}T00:00:00Z`);
  const desired = new Map();
  for (const activity of schedule.weeklyActivities) {
    const day = DAYS.indexOf(activity.day);
    if (day < 0 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(activity.startTime) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(activity.endTime) || activity.startTime >= activity.endTime ||
        !activity.courseCode || !activity.courseName || !activity.room ||
        !["LECTURE", "TUTORIAL", "LAB", "MEETING"].includes(activity.type) ||
        !["WEEKLY", "BIWEEKLY"].includes(activity.frequency)) {
      throw httpError(409, "A scheduled meeting is incomplete. Please contact advising before synchronizing.");
    }
    const first = new Date(firstDay.getTime() + ((day - firstDay.getUTCDay() + 7) % 7) * DAY);
    if (first > lastDay) continue;
    const date = first.toISOString().slice(0, 10);
    const interval = activity.frequency === "BIWEEKLY" ? 2 : 1;
    const count = Math.floor((lastDay - first) / (interval * 7 * DAY)) + 1;
    const course = schedule.courses.find((item) => item.courseId === activity.courseId);
    const offering = offerings.find((item) => String(item._id) === course?.courseOfferingId);
    const instructors = activity.supervisor || (offering?.instructors || []).map((person) => person.fullName).filter(Boolean).join(", ");
    const key = [activity.courseId, activity.type, activity.groupNumber, activity.day, activity.startTime, activity.endTime, activity.frequency].join("|");
    const id = hash(`${userId}|${schedule.scheduleId}|${key}`);
    const event = {
      summary: `${activity.courseCode} — ${activity.courseName} (${activity.type})`,
      description: `${activity.courseCode}: ${activity.courseName}\nSlot: ${activity.type}\nTime: ${formatTime(activity.startTime)}–${formatTime(activity.endTime)} (${TIME_ZONE})\nRoom: ${activity.room}${instructors ? `\nInstructor: ${instructors}` : ""}`,
      location: activity.room,
      start: { dateTime: `${date}T${activity.startTime}:00`, timeZone: TIME_ZONE },
      end: { dateTime: `${date}T${activity.endTime}:00`, timeZone: TIME_ZONE },
      recurrence: [`RRULE:FREQ=WEEKLY;INTERVAL=${interval};COUNT=${count}`],
      status: "confirmed",
    };
    event.extendedProperties = { private: { devs1Schedule: schedule.scheduleId, devs1Hash: hash(JSON.stringify(event)) } };
    desired.set(id, event);
  }
  return desired;
};

module.exports = { TIME_ZONE, buildCalendarEvents };
