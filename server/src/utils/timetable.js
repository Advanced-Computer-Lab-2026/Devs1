const timeToMinutes = (time) => {
  const match = String(time || "").match(/^(\d{2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const overlaps = (first, second) =>
  first.start < second.end && second.start < first.end;

module.exports = { timeToMinutes, overlaps };
