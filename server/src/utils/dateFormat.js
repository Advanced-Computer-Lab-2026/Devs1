const timeZone = "Africa/Cairo";
const calendarDate = /^\d{4}-\d{2}-\d{2}$/;
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "2-digit", year: "numeric", timeZone,
});
const timeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric", minute: "2-digit", hour12: true, timeZone,
});

const validDate = (value) => {
  if (value == null || value === "") return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  if (calendarDate.test(value) && (date.getUTCFullYear() < 1 || !date.toISOString().startsWith(`${value}T`))) return null;
  return date;
};

const formatCalendarDate = (date) => {
  const { day, month, year } = Object.fromEntries(dateFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${day}/${month}/${year.padStart(4, "0")}`;
};

const formatDate = (value, fallback = "—") => {
  const date = validDate(value);
  return date ? formatCalendarDate(date) : fallback;
};

const formatTimestamp = (value, fallback = "—") => {
  const date = validDate(value);
  if (!date) return fallback;
  if (calendarDate.test(value)) return formatCalendarDate(date);
  return `${formatCalendarDate(date)}, ${timeFormatter.format(date)}`;
};

module.exports = { formatDate, formatTimestamp };
