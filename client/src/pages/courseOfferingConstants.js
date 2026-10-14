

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

export const SLOT_TIME_PAIRS = [
  { start: "08:15", end: "09:45" },
  { start: "10:00", end: "11:30" },
  { start: "11:45", end: "13:15" },
  { start: "13:45", end: "15:15" },
  { start: "15:45", end: "17:15" },
];

export const statusLabel = (value) =>
  value.charAt(0) + value.slice(1).toLowerCase();

export const requiredGroupCounts = (course) => {
  return {
    LECTURE: (course?.lectureHours ?? 0) > 0 ? 1 : 0,
    TUTORIAL: 0,
    LAB: 0,
  };
};

export const requiredSlotCounts = (course) => ({
  LECTURE: Math.ceil((course?.lectureHours ?? 0) / HOURS_PER_GROUP),
  TUTORIAL: Math.round((course?.tutorialHours ?? 0) / HOURS_PER_GROUP),
  LAB: Math.round((course?.labHours ?? 0) / HOURS_PER_GROUP),
});
