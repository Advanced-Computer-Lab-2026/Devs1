const scheduleOptionLabel = (entries, groupNumber) => {
  const lectures = [...new Set((entries || []).map((entry) => entry.lectureGroupNumber).filter(Boolean))];
  const tutorials = [...new Set((entries || []).map((entry) => entry.tutorialGroupNumber).filter(Boolean))];
  return `${lectures.length === 1 ? `Lecture ${lectures[0]}` : `Lecture ${groupNumber}`}${tutorials.length === 1 ? ` · Tutorial ${tutorials[0]}` : tutorials.length > 1 ? ` · Tutorials ${tutorials.join(", ")}` : ""}`;
};

module.exports = scheduleOptionLabel;
