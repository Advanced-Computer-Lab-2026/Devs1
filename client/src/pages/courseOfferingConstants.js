

export const COMPONENT_TYPES = ["LECTURE", "TUTORIAL", "LAB"];

export const PUBLICATION_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "UNPUBLISHED",
  "CANCELLED",
];

export const MAJORS = ["CS", "DMET"];

export const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

export const ADMIN_ROLE = "ADMINISTRATOR";

// MET/DMET curriculum sheet: 2 contact hours = 1 lecture or 1 tutorial or 1 lab.
export const HOURS_PER_GROUP = 2;

export const statusLabel = (value) =>
  value.charAt(0) + value.slice(1).toLowerCase();

export const requiredGroupCounts = (course, numGroups = 1) => {
  const multiplier = Math.max(1, numGroups);
  return {
    LECTURE: Math.round((course?.lectureHours ?? 0) / HOURS_PER_GROUP),
    TUTORIAL: multiplier * Math.round((course?.tutorialHours ?? 0) / HOURS_PER_GROUP),
    LAB: multiplier * Math.round((course?.labHours ?? 0) / HOURS_PER_GROUP),
  };
};
