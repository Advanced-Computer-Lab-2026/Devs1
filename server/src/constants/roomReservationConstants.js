const { SLOT_TIME_PAIRS } = require("./slotTimes");

const ROOM_TYPES = ["LECTURE_HALL", "CLASSROOM", "LAB", "MEETING_ROOM", "OTHER"];
const WEEKDAYS = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"];
const DEFAULT_ALLOWED_DAYS = [...WEEKDAYS];
const ALL_SLOT_NUMBERS = SLOT_TIME_PAIRS.map((_, index) => index + 1);
const RESERVATION_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"];
const CLOSURE_REASON_TYPES = ["EXAM", "MAINTENANCE", "EVENT", "OTHER"];
const CLOSURE_STATUSES = ["ACTIVE", "CANCELLED"];
const OCCUPANCY_SOURCE_TYPES = ["RESERVATION", "CLOSURE"];

const inferRoomDefaults = (code = "") => {
  const upper = String(code || "").trim().toUpperCase();
  if (/^H\d+$/.test(upper) || /\bHALL\b/.test(upper)) {
    return {
      roomType: "LECTURE_HALL",
      capacity: 100,
      isBookable: true,
      allowedDays: [...DEFAULT_ALLOWED_DAYS],
      allowedSlots: [...ALL_SLOT_NUMBERS],
    };
  }
  if (/\bLAB\b/.test(upper)) {
    return {
      roomType: "LAB",
      capacity: 25,
      isBookable: true,
      allowedDays: [...DEFAULT_ALLOWED_DAYS],
      allowedSlots: [...ALL_SLOT_NUMBERS],
    };
  }
  if (/\b(MEETING|SEMINAR|CONF)\b/.test(upper)) {
    return {
      roomType: "MEETING_ROOM",
      capacity: 20,
      isBookable: true,
      allowedDays: [...DEFAULT_ALLOWED_DAYS],
      allowedSlots: [...ALL_SLOT_NUMBERS],
    };
  }
  return {
    roomType: "CLASSROOM",
    capacity: 30,
    isBookable: true,
    allowedDays: [...DEFAULT_ALLOWED_DAYS],
    allowedSlots: [...ALL_SLOT_NUMBERS],
  };
};

const slotsInRange = (firstSlot, lastSlot) => {
  const slots = [];
  for (let slot = Number(firstSlot); slot <= Number(lastSlot); slot += 1) {
    slots.push(slot);
  }
  return slots;
};

const weekdayForIsoDate = (isoDate) => {
  const dayStart = new Date(`${isoDate}T00:00:00.000Z`);
  return ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][dayStart.getUTCDay()];
};

module.exports = {
  ROOM_TYPES,
  WEEKDAYS,
  DEFAULT_ALLOWED_DAYS,
  ALL_SLOT_NUMBERS,
  RESERVATION_STATUSES,
  CLOSURE_REASON_TYPES,
  CLOSURE_STATUSES,
  OCCUPANCY_SOURCE_TYPES,
  inferRoomDefaults,
  slotsInRange,
  weekdayForIsoDate,
};
