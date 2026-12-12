export const ROOM_TYPE_LABELS = {
  LECTURE_HALL: "Lecture hall",
  CLASSROOM: "Classroom",
  LAB: "Lab",
  MEETING_ROOM: "Meeting room",
  OTHER: "Other",
};

export const WEEKDAY_LABELS = {
  SATURDAY: "Sat",
  SUNDAY: "Sun",
  MONDAY: "Mon",
  TUESDAY: "Tue",
  WEDNESDAY: "Wed",
  THURSDAY: "Thu",
  FRIDAY: "Fri",
};

export const RESERVATION_STATUS_LABELS = {
  PENDING: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

export const CLOSURE_REASON_LABELS = {
  EXAM: "Exam",
  MAINTENANCE: "Maintenance",
  EVENT: "Event",
  OTHER: "Other",
};

export const CLOSURE_STATUS_LABELS = {
  ACTIVE: "Active",
  CANCELLED: "Cancelled",
};

export const SLOT_TIMES = [
  { number: 1, start: "08:15", end: "09:45" },
  { number: 2, start: "10:00", end: "11:30" },
  { number: 3, start: "11:45", end: "13:15" },
  { number: 4, start: "13:45", end: "15:15" },
  { number: 5, start: "15:45", end: "17:15" },
];

export const formatRoomType = (type) => ROOM_TYPE_LABELS[type] || type || "—";

export const formatSlotRange = (firstSlot, lastSlot) => {
  const first = SLOT_TIMES[Number(firstSlot) - 1];
  const last = SLOT_TIMES[Number(lastSlot) - 1];
  const label = Number(firstSlot) === Number(lastSlot) ? `Slot ${firstSlot}` : `Slots ${firstSlot}–${lastSlot}`;
  return first && last ? `${label} (${first.start}–${last.end})` : label;
};

export const formatAllowedDays = (days = []) => {
  if (!days.length) return "None";
  if (days.length === 7) return "Every day";
  return days.map((day) => WEEKDAY_LABELS[day] || day).join(", ");
};

export const formatAllowedSlots = (slots = []) => {
  if (!slots.length) return "None";
  if (slots.length === 5) return "Slots 1–5";
  return `Slots ${[...slots].sort((a, b) => a - b).join(", ")}`;
};
