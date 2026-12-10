// Small helpers shared by the Demand Oracle's pure modules.

const SEASON_ORDER = { WINTER: 0, SPRING: 1, SUMMER: 2 };
// Winter and Spring are regular semesters; Summer is not.
const REGULAR_SEASONS = new Set(["WINTER", "SPRING"]);
// Student.major values; a group without a major is open to all of them.
const MAJORS = ["CS", "DMET"];

const id = (value) => String(value?._id ?? value);
const round = (digits) => (value) => Math.round(value * 10 ** digits) / 10 ** digits;

// Academic order: year first, then Winter < Spring < Summer (never createdAt).
const compareTerms = (a, b) => {
  if (a.academicYear !== b.academicYear) return a.academicYear < b.academicYear ? -1 : 1;
  return SEASON_ORDER[a.season] - SEASON_ORDER[b.season];
};

// Most frequent value; ties go to the smaller value (the cautious choice for sizes).
const mostCommon = (values, fallback = null) => {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? fallback;
};

module.exports = {
  SEASON_ORDER, REGULAR_SEASONS, MAJORS, id, compareTerms, mostCommon,
  round1: round(1), round2: round(2), round4: round(4),
};
