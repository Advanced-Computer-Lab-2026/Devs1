const Room = require("../models/Room");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const BachelorOffering = require("../models/BachelorOffering");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");
const { timeToMinutes, overlaps } = require("../utils/timetable");
const { roomLocationKeys, parseRoomCode } = require("../utils/roomCode");

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const addDays = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const cairoNow = (now = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};
const nextSearchWindow = (now = cairoNow()) => {
  const slotIndex = SLOT_TIME_PAIRS.findIndex((slot) => slot.start > now.time);
  if (slotIndex !== -1) {
    return { date: now.date, firstSlot: slotIndex + 1, lastSlot: slotIndex + 1 };
  }
  return { date: addDays(now.date, 1), firstSlot: 1, lastSlot: 1 };
};
const catalogueFilter = (query, user, admin = false) => ({
  ...(!admin ? { isActive: true } : {}),
  ...(user.role === "STUDENT" ? { isVisibleToStudents: true } : {}),
  ...Object.fromEntries(["building", "section", "floor"].filter((key) => query[key] !== undefined).map((key) => [key, query[key]])),
});
const pageResult = (rooms, query) => ({
  rooms: rooms.slice((query.page - 1) * query.limit, query.page * query.limit),
  total: rooms.length, page: query.page, limit: query.limit,
});
const listRooms = async (query, user) => {
  const filter = catalogueFilter(query, user, true);
  const [rooms, total] = await Promise.all([
    Room.find(filter).sort({ code: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    Room.countDocuments(filter),
  ]);
  return { rooms, total, page: query.page, limit: query.limit };
};
const metadata = async (user) => {
  const filter = catalogueFilter({}, user);
  const now = cairoNow();
  const [buildings, sections, floors] = await Promise.all(["building", "section", "floor"].map((key) => Room.distinct(key, filter)));
  return { slots: SLOT_TIME_PAIRS.map((slot, i) => ({ ...slot, number: i + 1 })),
    buildings: buildings.filter((v) => v !== null).sort(),
    sections: sections.filter((v) => v !== null).sort((a, b) => a - b),
    floors: floors.filter((v) => v !== null).sort((a, b) => a - b),
    today: now.date,
    defaultSearch: nextSearchWindow(now) };
};
const findAvailableRooms = async (query, user) => {
  const now = cairoNow();
  const first = SLOT_TIME_PAIRS[query.firstSlot - 1];
  const last = SLOT_TIME_PAIRS[query.lastSlot - 1];
  if (query.date < now.date || (query.date === now.date && first.start <= now.time)) {
    throw fail("Choose a date and slot that have not started yet.");
  }
  const dayStart = new Date(`${query.date}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const day = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][dayStart.getUTCDay()];
  // Academic term boundaries are date-only values. Include the entire end date.
  const terms = await AcademicTerm.find({ teachingStartDate: { $lt: dayEnd }, teachingEndDate: { $gte: dayStart } }).select("_id").lean();
  const termIds = terms.map((term) => term._id);
  const [rooms, offerings, bachelorOfferings] = await Promise.all([
    Room.find(catalogueFilter(query, user)).sort({ code: 1 }).lean(),
    CourseOffering.find({ academicTerm: { $in: termIds }, publicationStatus: "PUBLISHED", "groups.day": day }).select("groups").lean(),
    BachelorOffering.find({ academicTerm: { $in: termIds }, publicationStatus: "PUBLISHED", "meetings.day": day }).select("meetings").lean(),
  ]);
  const requested = { start: timeToMinutes(first.start), end: timeToMinutes(last.end) };
  const occupied = new Set();
  const inspect = (meeting, location) => {
    if (meeting.day !== day) return;
    if (overlaps(requested, { start: timeToMinutes(meeting.startTime), end: timeToMinutes(meeting.endTime) })) {
      roomLocationKeys(location).forEach((key) => occupied.add(key));
    }
  };
  // All biweekly rows block both weeks: the existing schema has no week parity.
  offerings.forEach((offering) => offering.groups.forEach((group) => inspect(group, group.room)));
  bachelorOfferings.forEach((offering) => offering.meetings.forEach((meeting) => inspect(meeting, meeting.location)));
  return { ...pageResult(rooms.filter((room) => !roomLocationKeys(room.code).some((key) => occupied.has(key))), query),
    date: query.date, firstSlot: query.firstSlot, lastSlot: query.lastSlot };
};
const updateRoom = async (id, updates) => {
  const room = await Room.findByIdAndUpdate(id, { $set: updates }, { returnDocument: "after", runValidators: true });
  if (!room) throw fail("Room not found.", 404);
  return room;
};
const importRooms = async (names = require("../../data/campusRooms.json")) => {
  const parsed = [...new Set(names.map((name) => parseRoomCode(name).code))].map(parseRoomCode);
  // Validate all rows before writing; reruns never overwrite admin preferences.
  for (const row of parsed) await new Room(row).validate();
  await Room.init();
  let inserted = 0;
  for (const row of parsed) {
    try {
      const now = new Date();
      const result = await Room.updateOne({ code: row.code }, { $setOnInsert: { ...row, isActive: true, isVisibleToStudents: true, createdAt: now, updatedAt: now } }, { upsert: true, runValidators: true, timestamps: false });
      inserted += result.upsertedCount;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  return { inserted, existing: parsed.length - inserted, total: parsed.length };
};
module.exports = { listRooms, metadata, findAvailableRooms, updateRoom, importRooms, cairoNow, nextSearchWindow };
