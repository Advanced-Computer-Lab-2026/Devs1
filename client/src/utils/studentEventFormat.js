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

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function timeToMinutes(hhmm) {
  const match = HHMM_PATTERN.exec(hhmm || "");
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(totalMinutes) {
  if (!Number.isInteger(totalMinutes) || totalMinutes < 0 || totalMinutes >= 24 * 60) {
    return "";
  }
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function formatDurationBadge(durationMinutes) {
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return "";
  if (durationMinutes < 60) {
    return `${durationMinutes} ${durationMinutes === 1 ? "min" : "mins"}`;
  }
  const hours = Math.floor(durationMinutes / 60);
  const mins = durationMinutes % 60;
  if (mins === 0) return `${hours} ${hours === 1 ? "hr" : "hrs"}`;
  if (mins === 30) return `${hours}.5 hrs`;
  return `${hours} ${hours === 1 ? "hr" : "hrs"} ${mins} mins`;
}

const normalizePeriodToken = (raw) =>
  String(raw || "")
    .toLowerCase()
    .replace(/\./g, "")
    .trim();

export function parseFlexibleTimeInput(raw) {
  const text = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!text) return null;

  // Compact 3-4 digit numeric input without colon, e.g., "930am", "420pm", "1620"
  const compactMatch = /^(\d{3,4})\s*(a\.?m\.?|p\.?m\.?|a|p)?$/.exec(text);
  if (compactMatch) {
    const digits = compactMatch[1];
    const period = normalizePeriodToken(compactMatch[2]);
    const hoursRaw = Number(digits.slice(0, digits.length - 2));
    const minutes = Number(digits.slice(-2));
    if (minutes > 59) return null;
    if (period) {
      if (hoursRaw < 1 || hoursRaw > 12) return null;
      const isPm = period.startsWith("p");
      const h24 = (hoursRaw % 12) + (isPm ? 12 : 0);
      return minutesToTime(h24 * 60 + minutes);
    }
    if (hoursRaw < 0 || hoursRaw > 23) return null;
    return minutesToTime(hoursRaw * 60 + minutes);
  }

  // Standard 12h or 24h formats: "9", "9am", "4:20 PM", "4:20 p.m.", "4.20 pm", "16:20", "2:30p"
  const match = /^(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?$/.exec(text);
  if (!match) return null;
  const hoursRaw = Number(match[1]);
  const minutes = match[2] !== undefined ? Number(match[2]) : 0;
  const period = normalizePeriodToken(match[3]);
  if (minutes < 0 || minutes > 59) return null;

  if (period) {
    if (hoursRaw < 1 || hoursRaw > 12) return null;
    const isPm = period.startsWith("p");
    const h24 = (hoursRaw % 12) + (isPm ? 12 : 0);
    return minutesToTime(h24 * 60 + minutes);
  }

  if (hoursRaw < 0 || hoursRaw > 23) return null;
  return minutesToTime(hoursRaw * 60 + minutes);
}

/**
 * Returns one or two exact HH:mm candidate times for free-typed input (e.g. "4:20 PM" -> ["16:20"],
 * "4:20" -> ["04:20", "16:20"], smartly ordered when referenceTime is given for end times).
 */
export function getCustomTimeCandidates(raw, { referenceTime = "", sameDay = true } = {}) {
  const text = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!text) return [];

  const parsed = parseFlexibleTimeInput(text);
  if (!parsed) return [];

  const startMinutes = sameDay ? timeToMinutes(referenceTime) : null;
  const buildCandidate = (hhmm) => {
    const mins = timeToMinutes(hhmm);
    const duration =
      startMinutes !== null && mins !== null && mins > startMinutes
        ? formatDurationBadge(mins - startMinutes)
        : "";
    return {
      value: hhmm,
      label: formatTime(hhmm),
      duration,
    };
  };

  // Check if the user entered an ambiguous 1-12 hour without AM/PM and without leading zero (e.g. "4:20")
  const explicitPeriod = /(a\.?m\.?|p\.?m\.?|a|p)$/.test(text);
  const leadingZero = /^0\d/.test(text);
  const [hStr, mStr] = parsed.split(":");
  const hour = Number(hStr);
  const minutes = Number(mStr);

  let values;
  if (!explicitPeriod && !leadingZero && hour >= 1 && hour <= 12) {
    const amVal = minutesToTime((hour % 12) * 60 + minutes);
    const pmVal = minutesToTime(((hour % 12) + 12) * 60 + minutes);
    // For "12:20", put 12:20 PM first then 12:20 AM; otherwise AM then PM (or PM first if after startTime)
    values = hour === 12 ? [pmVal, amVal] : [amVal, pmVal];
  } else {
    values = [parsed];
  }

  if (startMinutes !== null) {
    const afterStart = values.filter((val) => {
      const mins = timeToMinutes(val);
      return mins !== null && mins > startMinutes;
    });
    if (afterStart.length > 0) {
      values = afterStart;
    }
  }

  return Array.from(new Set(values)).map(buildCandidate);
}

const WHOLE_TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, index) => {
  const totalMinutes = index * 15;
  const value = minutesToTime(totalMinutes);
  return { value, label: formatTime(value), duration: "" };
});

export function getWholeTimeOptions(currentValue) {
  if (!HHMM_PATTERN.test(currentValue || "")) return WHOLE_TIME_OPTIONS;
  if (WHOLE_TIME_OPTIONS.some((option) => option.value === currentValue)) return WHOLE_TIME_OPTIONS;
  return [
    ...WHOLE_TIME_OPTIONS,
    { value: currentValue, label: formatTime(currentValue), duration: "" },
  ].sort((left, right) => left.value.localeCompare(right.value));
}

export function getEndTimeOptions({ startTime = "", sameDay = true, currentValue = "" } = {}) {
  const startMinutes = sameDay ? timeToMinutes(startTime) : null;
  if (startMinutes === null) {
    return getWholeTimeOptions(currentValue);
  }

  const options = [];
  for (let offset = 15; startMinutes + offset < 24 * 60; offset += 15) {
    const mins = startMinutes + offset;
    const value = minutesToTime(mins);
    options.push({
      value,
      label: formatTime(value),
      duration: formatDurationBadge(offset),
    });
  }

  const currentMinutes = timeToMinutes(currentValue);
  if (
    currentMinutes !== null &&
    currentMinutes > startMinutes &&
    !options.some((item) => item.value === currentValue)
  ) {
    options.push({
      value: currentValue,
      label: formatTime(currentValue),
      duration: formatDurationBadge(currentMinutes - startMinutes),
    });
    options.sort((left, right) => left.value.localeCompare(right.value));
  }

  return options;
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
