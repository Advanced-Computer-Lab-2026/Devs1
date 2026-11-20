// Display text only. Database/API clock values remain in HH:mm format.
const formatTime = (value) => {
  if (typeof value !== "string") return "—";
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return "—";
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
};
module.exports = { formatTime };
