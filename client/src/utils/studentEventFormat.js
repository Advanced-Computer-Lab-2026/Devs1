import { formatDate } from "./dateFormat";
import { formatTime } from "./timeFormat";

export const EVENT_CATEGORIES = [
  { value: "QUIZ", label: "Quiz" },
  { value: "EXAM", label: "Exam" },
  { value: "DEADLINE", label: "Deadline" },
  { value: "ASSIGNMENT", label: "Assignment" },
  { value: "GENERAL", label: "General event" },
];

export const CATEGORY_LABELS = Object.fromEntries(
  EVENT_CATEGORIES.map((item) => [item.value, item.label])
);

export const REMINDER_OPTIONS = [
  { value: "", label: "Default / None" },
  { value: "0", label: "At start time" },
  { value: "15", label: "15 minutes before" },
  { value: "30", label: "30 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

const WHOLE_TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, index) => {
  const totalMinutes = index * 15;
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  const value = `${hours}:${minutes}`;
  return { value, label: formatTime(value) };
});

export function getWholeTimeOptions(currentValue) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(currentValue || "")) return WHOLE_TIME_OPTIONS;
  if (WHOLE_TIME_OPTIONS.some((option) => option.value === currentValue)) return WHOLE_TIME_OPTIONS;
  return [...WHOLE_TIME_OPTIONS, { value: currentValue, label: formatTime(currentValue) }].sort(
    (left, right) => left.value.localeCompare(right.value)
  );
}

export function formatEventTiming(event) {
  if (!event?.startDate) return "—";
  const startDay = formatDate(event.startDate);
  if (event.isAllDay) {
    if (event.endDate && event.endDate !== event.startDate) {
      return `${startDay} – ${formatDate(event.endDate)} · All day`;
    }
    return `${startDay} · All day`;
  }
  const startClock = event.startTime ? formatTime(event.startTime) : "";
  if (!event.endTime) {
    return startClock ? `${startDay} · ${startClock}` : startDay;
  }
  const endClock = formatTime(event.endTime);
  if (!event.endDate || event.endDate === event.startDate) {
    return `${startDay} · ${startClock} – ${endClock}`;
  }
  return `${startDay}, ${startClock} – ${formatDate(event.endDate)}, ${endClock}`;
}

const addDaysIso = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const addMinutesWall = (isoDate, hhmm, deltaMinutes) => {
  const [h, m] = hhmm.split(":").map(Number);
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCHours(h, m + deltaMinutes, 0, 0);
  return {
    date: dt.toISOString().slice(0, 10),
    time: `${String(dt.getUTCHours()).padStart(2, "0")}:${String(dt.getUTCMinutes()).padStart(2, "0")}`,
  };
};

export function buildGoogleCalendarTemplateUrl(event) {
  if (!event?.startDate) return "https://calendar.google.com/calendar/render?action=TEMPLATE";
  const params = new URLSearchParams({ action: "TEMPLATE" });
  const label = CATEGORY_LABELS[event.category] || "Event";
  params.set("text", event.category && event.category !== "GENERAL" ? `[${label}] ${event.title}` : event.title);

  if (event.isAllDay) {
    const startCompact = event.startDate.replaceAll("-", "");
    const endCompact = addDaysIso(event.endDate || event.startDate, 1).replaceAll("-", "");
    params.set("dates", `${startCompact}/${endCompact}`);
  } else {
    const startTime = event.startTime || "09:00";
    const startCompact = `${event.startDate.replaceAll("-", "")}T${startTime.replace(":", "")}00`;
    let endDate = event.endDate || event.startDate;
    let endTime = event.endTime;
    if (!endTime) {
      const added = addMinutesWall(event.startDate, startTime, event.category === "DEADLINE" ? 15 : 60);
      endDate = added.date;
      endTime = added.time;
    }
    const endCompact = `${endDate.replaceAll("-", "")}T${endTime.replace(":", "")}00`;
    params.set("dates", `${startCompact}/${endCompact}`);
    params.set("ctz", "Africa/Cairo");
  }

  const detailLines = [];
  if (event.course?.code) {
    detailLines.push(`Course: ${event.course.code}${event.course.name ? ` — ${event.course.name}` : ""}`);
  }
  if (event.description) detailLines.push(event.description);
  if (detailLines.length) params.set("details", detailLines.join("\n\n"));
  if (event.location) params.set("location", event.location);

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
