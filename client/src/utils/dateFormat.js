const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const displayDatePattern = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const dateFormatters = new Map();
const timeFormatters = new Map();

export function parseDisplayDate(value) {
  const match = displayDatePattern.exec(value);
  if (!match || match[3] === "0000") return "";
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${iso}T`) ? iso : "";
}

export function formatDate(value, { timeZone, fallback = "—" } = {}) {
  if (typeof value === "string") {
    const match = isoDatePattern.exec(value);
    if (match) {
      const [, year, month, day] = match;
      const display = `${day}/${month}/${year}`;
      return parseDisplayDate(display) ? display : fallback;
    }
  }
  if (value == null || value === "") return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return fallback;
  if (!dateFormatters.has(timeZone)) {
    dateFormatters.set(timeZone, new Intl.DateTimeFormat("en-GB", {
      day: "2-digit", month: "2-digit", year: "numeric", timeZone,
    }));
  }
  const parts = dateFormatters.get(timeZone).formatToParts(date);
  const { day, month, year } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${day}/${month}/${year.padStart(4, "0")}`;
}

export function formatTimestamp(value, { timeZone, fallback = "—" } = {}) {
  const day = formatDate(value, { timeZone, fallback: "" });
  if (!day) return fallback;
  if (typeof value === "string" && isoDatePattern.test(value)) return day;
  if (!timeFormatters.has(timeZone)) {
    timeFormatters.set(timeZone, new Intl.DateTimeFormat("en-US", {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone,
    }));
  }
  const time = timeFormatters.get(timeZone).format(new Date(value));
  return `${day}, ${time}`;
}
