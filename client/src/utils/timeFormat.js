// Display-only conversion. Keep API values, sorting and clash checks in HH:mm.
export const formatTime = (value) => {
  if (typeof value !== "string") return "—";
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return "—";
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
};

export { formatDate as formatDateDDMMYYYY, formatTimestamp } from "./dateFormat.js";
