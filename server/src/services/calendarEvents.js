const { formatTime } = require("../utils/timeFormat");
const { hash, httpError } = require("./calendarSecurity");

const TIME_ZONE = "Africa/Cairo";
const DAY = 86400000;
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const CATEGORY_LABELS = {
  QUIZ: "Quiz",
  EXAM: "Exam",
  DEADLINE: "Deadline",
  ASSIGNMENT: "Assignment",
  GENERAL: "Event",
};

const dateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const calendarDate = (date) => {
  const parts = Object.fromEntries(dateFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const isValidIsoDate = (value) => {
  const match = ISO_DATE_PATTERN.exec(String(value || ""));
  if (!match || match[1] === "0000") return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${value}T`);
};

const addDaysIso = (isoDate, deltaDays) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
};

const cairoWallParts = (date) => {
  const map = Object.fromEntries(dateTimeFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour === "24" ? "00" : map.hour}:${map.minute}`,
    utcEquivalentMs: Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour === "24" ? 0 : map.hour),
      Number(map.minute),
      Number(map.second || 0)
    ),
  };
};

// Converts a Cairo local date (YYYY-MM-DD) and optional HH:mm time to the exact UTC Date.
const cairoDateTimeToDate = (isoDate, time = "00:00") => {
  if (!isValidIsoDate(isoDate)) throw httpError(400, "A valid date (YYYY-MM-DD) is required.");
  const timeMatch = TIME_PATTERN.exec(time);
  if (!timeMatch) throw httpError(400, "A valid HH:mm time is required.");
  const [year, month, day] = isoDate.split("-").map(Number);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const targetMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  // Two refinement steps handle Africa/Cairo DST transitions deterministically.
  let guess = new Date(targetMs - 2 * 3600000);
  for (let i = 0; i < 2; i++) {
    const actual = cairoWallParts(guess);
    guess = new Date(guess.getTime() + (targetMs - actual.utcEquivalentMs));
  }
  return guess;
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

const studentGoogleEventId = (userId, eventId) => hash(`${userId}|event|${eventId}`);

const buildGoogleStudentEvent = (eventDoc) => {
  const categoryLabel = CATEGORY_LABELS[eventDoc.category] || "Event";
  const courseCode = eventDoc.course?.code || "";
  const courseName = eventDoc.course?.name || "";
  const summary = eventDoc.category === "GENERAL"
    ? eventDoc.title
    : `[${categoryLabel}] ${eventDoc.title}`;

  const descLines = [`Category: ${categoryLabel}`];
  if (courseCode) {
    descLines.push(`Course: ${courseCode}${courseName ? ` — ${courseName}` : ""}`);
  }
  let start;
  let end;
  let endOmitted = false;

  if (eventDoc.isAllDay) {
    const startIso = eventDoc.startDate;
    const inclusiveEndIso = eventDoc.endDate || startIso;
    if (!eventDoc.endDate) endOmitted = true;
    start = { date: startIso };
    end = { date: addDaysIso(inclusiveEndIso, 1) };
  } else {
    start = { dateTime: `${eventDoc.startDate}T${eventDoc.startTime}:00`, timeZone: TIME_ZONE };
    if (eventDoc.endTime) {
      const endIso = eventDoc.endDate || eventDoc.startDate;
      end = { dateTime: `${endIso}T${eventDoc.endTime}:00`, timeZone: TIME_ZONE };
    } else {
      endOmitted = true;
      const durationMs = (eventDoc.category === "DEADLINE" ? 15 : 60) * 60000;
      const startUtc = eventDoc.startAt ? new Date(eventDoc.startAt) : cairoDateTimeToDate(eventDoc.startDate, eventDoc.startTime);
      const endParts = cairoWallParts(new Date(startUtc.getTime() + durationMs));
      end = { dateTime: `${endParts.date}T${endParts.time}:00`, timeZone: TIME_ZONE };
    }
  }

  if (endOmitted && !eventDoc.isAllDay) {
    descLines.push(`Time: ${formatTime(eventDoc.startTime)} (${TIME_ZONE}, no end time set)`);
  }
  if (eventDoc.description) {
    descLines.push("", eventDoc.description);
  }

  const payload = {
    summary,
    description: descLines.join("\n"),
    ...(eventDoc.location ? { location: eventDoc.location } : {}),
    start,
    end,
    reminders: eventDoc.reminderMinutes != null
      ? { useDefault: false, overrides: [{ method: "popup", minutes: eventDoc.reminderMinutes }] }
      : { useDefault: true },
    status: "confirmed",
    extendedProperties: {
      private: {
        devs1Event: String(eventDoc._id),
        devs1Category: eventDoc.category,
        devs1Student: String(eventDoc.student),
      },
    },
  };

  return payload;
};

module.exports = {
  TIME_ZONE,
  CATEGORY_LABELS,
  isValidIsoDate,
  addDaysIso,
  cairoDateTimeToDate,
  buildCalendarEvents,
  studentGoogleEventId,
  buildGoogleStudentEvent,
};
