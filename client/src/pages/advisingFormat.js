export const seasonLabel = (season) =>
  season ? season.charAt(0) + season.slice(1).toLowerCase() : "";

export const WAITING_ON_LABELS = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", STUDENT: "Student" };

export const termLabel = (term) =>
  term ? `${seasonLabel(term.season)} ${term.academicYear}` : "";

export const ATTEMPT_LABELS = {
  REGULAR: "Regular",
  FIRST_MAKEUP: "First makeup",
  SECOND_MAKEUP: "Second makeup",
};

// Requirement 60: majors as staff know them (the CS major is CSEN).
export const MAJOR_LABELS = { CS: "CSEN", DMET: "DMET" };

export const COURSE_TYPE_LABELS = {
  CORE: "Core",
  ELECTIVE: "Elective",
  HUMA: "Humanities",
};

export const formatHours = (hours) =>
  Number.isInteger(hours) ? String(hours) : hours.toFixed(1);

export const coursePricePerHour = (item) => {
  const hours = Number(item?.requestedHours);
  const courseTotal = Number(item?.subtotal);
  if (item?.subtotal == null || !Number.isFinite(hours) || hours <= 0 || !Number.isFinite(courseTotal)) {
    return null;
  }
  return courseTotal / hours;
};

export const formatDateTime = (value) =>
  new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", hour12: true });

const RELATIVE_UNITS = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

const relativeFormatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export const formatRelative = (value) => {
  const seconds = (new Date(value).getTime() - Date.now()) / 1000;
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) {
      return relativeFormatter.format(Math.round(seconds / size), unit);
    }
  }
  return "just now";
};
