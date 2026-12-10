const mongoose = require("mongoose");
const Room = require("../models/Room");
const RoomOccupancy = require("../models/RoomOccupancy");
const RoomReservation = require("../models/RoomReservation");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const BachelorOffering = require("../models/BachelorOffering");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");
const {
  ROOM_TYPES,
  WEEKDAYS,
  DEFAULT_ALLOWED_DAYS,
  ALL_SLOT_NUMBERS,
  inferRoomDefaults,
  slotsInRange,
  weekdayForIsoDate,
} = require("../constants/roomReservationConstants");
const { timeToMinutes, overlaps } = require("../utils/timetable");
const { roomLocationKeys, parseRoomCode } = require("../utils/roomCode");

const fail = (message, statusCode = 400, extra = {}) =>
  Object.assign(new Error(message), { statusCode, ...extra });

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

const normalizeRoom = (room) => {
  if (!room) return null;
  const plain = typeof room.toObject === "function" ? room.toObject() : { ...room };
  const inferred = inferRoomDefaults(plain.code);
  delete plain.bookingLockVersion;
  return {
    ...plain,
    roomType: plain.roomType || inferred.roomType,
    capacity: plain.capacity !== undefined ? plain.capacity : inferred.capacity,
    isBookable: plain.isBookable !== undefined ? plain.isBookable : true,
    allowedDays: Array.isArray(plain.allowedDays) ? plain.allowedDays : [...DEFAULT_ALLOWED_DAYS],
    allowedSlots: Array.isArray(plain.allowedSlots) ? plain.allowedSlots : [...ALL_SLOT_NUMBERS],
  };
};

const assertSlotWindowNotStarted = (date, firstSlot, now = cairoNow()) => {
  const first = SLOT_TIME_PAIRS[Number(firstSlot) - 1];
  if (!first || date < now.date || (date === now.date && first.start <= now.time)) {
    throw fail("Choose a date and slot that have not started yet.", 400);
  }
};

const runRoomTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const catalogueFilter = (query, user, admin = false) => ({
  ...(!admin ? { isActive: true } : {}),
  ...(user.role === "STUDENT" ? { isVisibleToStudents: true } : {}),
  ...(query.search ? { code: { $regex: escapeRegex(query.search), $options: "i" } } : {}),
  ...Object.fromEntries(["building", "section", "floor"].filter((key) => query[key] !== undefined).map((key) => [key, query[key]])),
});

const pageResult = (rooms, query) => ({
  rooms: rooms.slice((query.page - 1) * query.limit, query.page * query.limit),
  total: rooms.length, page: query.page, limit: query.limit,
});

const getTimetableOccupiedRoomKeys = async ({ date, firstSlot, lastSlot, session = null }) => {
  const first = SLOT_TIME_PAIRS[Number(firstSlot) - 1];
  const last = SLOT_TIME_PAIRS[Number(lastSlot) - 1];
  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const day = weekdayForIsoDate(date);
  const attachSession = (q) => (session ? q.session(session) : q);
  // Academic term boundaries are date-only values. Include the entire end date.
  const terms = await attachSession(
    AcademicTerm.find({ teachingStartDate: { $lt: dayEnd }, teachingEndDate: { $gte: dayStart } }).select("_id")
  ).lean();
  const termIds = terms.map((term) => term._id);
  if (!termIds.length) return new Set();
  const [offerings, bachelorOfferings] = await Promise.all([
    attachSession(
      CourseOffering.find({ academicTerm: { $in: termIds }, publicationStatus: "PUBLISHED", "groups.day": day }).select("groups")
    ).lean(),
    attachSession(
      BachelorOffering.find({ academicTerm: { $in: termIds }, publicationStatus: "PUBLISHED", "meetings.day": day }).select("meetings")
    ).lean(),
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
  return occupied;
};

const checkRoomEligibility = ({ room, role, date, firstSlot, lastSlot, attendeeCount }) => {
  const normalized = normalizeRoom(room);
  if (!normalized.isActive) {
    throw fail("This room is currently inactive and cannot be requested.", 409);
  }
  if (role === "STUDENT" && !normalized.isVisibleToStudents) {
    throw fail("This room is not available for student reservations.", 403);
  }
  if (!normalized.isBookable) {
    throw fail("This room is not currently open for reservations.", 409);
  }
  if (normalized.capacity == null || normalized.capacity < 1) {
    throw fail("This room does not have a confirmed capacity for reservations.", 409);
  }
  if (attendeeCount != null && attendeeCount > normalized.capacity) {
    throw fail(`Attendee count exceeds this room's capacity (${normalized.capacity}).`, 400);
  }
  const day = weekdayForIsoDate(date);
  if (!normalized.allowedDays.includes(day)) {
    throw fail(`This room is not available for reservations on ${day.charAt(0) + day.slice(1).toLowerCase()}.`, 409);
  }
  const slots = slotsInRange(firstSlot, lastSlot);
  if (!slots.every((slot) => normalized.allowedSlots.includes(slot))) {
    throw fail("One or more selected slots are outside this room's allowed booking hours.", 409);
  }
  return normalized;
};

const listRooms = async (query, user) => {
  const filter = catalogueFilter(query, user, true);
  if (query.roomType !== undefined || query.isBookable !== undefined) {
    const all = (await Room.find(filter).sort({ code: 1 }).lean()).map(normalizeRoom).filter((room) => {
      if (query.roomType !== undefined && room.roomType !== query.roomType) return false;
      if (query.isBookable !== undefined && room.isBookable !== query.isBookable) return false;
      return true;
    });
    return pageResult(all, query);
  }
  const [rooms, total] = await Promise.all([
    Room.find(filter).sort({ code: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    Room.countDocuments(filter),
  ]);
  return { rooms: rooms.map(normalizeRoom), total, page: query.page, limit: query.limit };
};

const metadata = async (user) => {
  const filter = catalogueFilter({}, user);
  const now = cairoNow();
  const [buildings, sections, floors] = await Promise.all(["building", "section", "floor"].map((key) => Room.distinct(key, filter)));
  return {
    slots: SLOT_TIME_PAIRS.map((slot, i) => ({ ...slot, number: i + 1 })),
    buildings: buildings.filter((v) => v !== null).sort(),
    sections: sections.filter((v) => v !== null).sort((a, b) => a - b),
    floors: floors.filter((v) => v !== null).sort((a, b) => a - b),
    roomTypes: [...ROOM_TYPES],
    weekdays: [...WEEKDAYS],
    today: now.date,
    defaultSearch: nextSearchWindow(now),
  };
};

const findAvailableRooms = async (query, user) => {
  assertSlotWindowNotStarted(query.date, query.firstSlot);
  const day = weekdayForIsoDate(query.date);
  const slots = slotsInRange(query.firstSlot, query.lastSlot);
  const [rooms, timetableOccupied, occupancies] = await Promise.all([
    Room.find(catalogueFilter(query, user)).sort({ code: 1 }).lean(),
    getTimetableOccupiedRoomKeys({ date: query.date, firstSlot: query.firstSlot, lastSlot: query.lastSlot }),
    RoomOccupancy.find({ date: query.date, slotNumber: { $in: slots } }).select("room").lean(),
  ]);
  const occupiedRoomIds = new Set(occupancies.map((item) => String(item.room)));
  const available = rooms
    .map(normalizeRoom)
    .filter((room) => {
      if (!room.isBookable) return false;
      if (room.capacity == null || room.capacity < 1) return false;
      if (query.attendeeCount !== undefined && room.capacity < query.attendeeCount) return false;
      if (query.roomType !== undefined && room.roomType !== query.roomType) return false;
      if (!room.allowedDays.includes(day)) return false;
      if (!slots.every((slot) => room.allowedSlots.includes(slot))) return false;
      if (occupiedRoomIds.has(String(room._id))) return false;
      if (roomLocationKeys(room.code).some((key) => timetableOccupied.has(key))) return false;
      return true;
    })
    .map((room) => ({ ...room, availabilityStatus: "Available to request" }));
  return {
    ...pageResult(available, query),
    date: query.date,
    firstSlot: query.firstSlot,
    lastSlot: query.lastSlot,
  };
};

const updateRoom = async (id, updates) => {
  const existing = await Room.findById(id);
  if (!existing) throw fail("Room not found.", 404);
  const normalized = normalizeRoom(existing);
  const nextBookable = updates.isBookable !== undefined ? updates.isBookable : normalized.isBookable;
  const nextCapacity = updates.capacity !== undefined ? updates.capacity : normalized.capacity;
  if (nextBookable && (nextCapacity == null || nextCapacity < 1)) {
    throw fail("Set a positive room capacity before enabling reservations for this room.", 400);
  }
  const room = await Room.findByIdAndUpdate(id, { $set: updates }, { returnDocument: "after", runValidators: true });
  return normalizeRoom(room);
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
      const defaults = inferRoomDefaults(row.code);
      const result = await Room.updateOne(
        { code: row.code },
        {
          $setOnInsert: {
            ...row,
            ...defaults,
            isActive: true,
            isVisibleToStudents: true,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, runValidators: true, timestamps: false }
      );
      inserted += result.upsertedCount;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  return { inserted, existing: parsed.length - inserted, total: parsed.length };
};

// Checks whether publishing/editing timetable meetings conflicts with upcoming
// approved room reservations during the term's teaching dates. When a session
// is provided, touches matched Room docs so concurrent approvals serialize.
const assertNoApprovedReservationConflictsForOffering = async ({ academicTermId, items = [], session = null }) => {
  if (!academicTermId || !items.length) return;
  const attachSession = (q) => (session ? q.session(session) : q);
  const term = await attachSession(
    AcademicTerm.findById(academicTermId).select("teachingStartDate teachingEndDate")
  ).lean();
  if (!term?.teachingStartDate || !term?.teachingEndDate) return;

  const itemEntries = items
    .filter((item) => item && item.day && item.startTime && item.endTime && item.room)
    .map((item) => ({
      day: item.day,
      start: timeToMinutes(item.startTime),
      end: timeToMinutes(item.endTime),
      keys: roomLocationKeys(item.room),
      rawRoom: item.room,
    }))
    .filter((item) => item.keys.length > 0);
  if (!itemEntries.length) return;

  const targetKeys = new Set(itemEntries.flatMap((item) => item.keys));
  const allRooms = await attachSession(Room.find({}).select("_id code")).lean();
  const matchedRooms = allRooms.filter((room) => roomLocationKeys(room.code).some((key) => targetKeys.has(key)));
  if (!matchedRooms.length) return;

  const matchedRoomIds = matchedRooms.map((room) => room._id);
  if (session) {
    await Room.updateMany({ _id: { $in: matchedRoomIds } }, { $inc: { bookingLockVersion: 1 } }, { session });
  }

  const now = cairoNow();
  const termStart = new Date(term.teachingStartDate).toISOString().slice(0, 10);
  const termEnd = new Date(term.teachingEndDate).toISOString().slice(0, 10);
  const minDate = termStart > now.date ? termStart : now.date;
  if (minDate > termEnd) return;

  const occupancies = await attachSession(
    RoomOccupancy.find({
      sourceType: "RESERVATION",
      room: { $in: matchedRoomIds },
      date: { $gte: minDate, $lte: termEnd },
    })
  ).lean();
  if (!occupancies.length) return;

  const conflictingReservationIds = new Set();
  const conflictSummaries = [];

  for (const occ of occupancies) {
    const slot = SLOT_TIME_PAIRS[occ.slotNumber - 1];
    if (!slot) continue;
    if (occ.date === now.date && slot.end <= now.time) continue;
    const occDay = weekdayForIsoDate(occ.date);
    const occKeys = roomLocationKeys(occ.roomCode);
    const occRange = { start: timeToMinutes(slot.start), end: timeToMinutes(slot.end) };
    const hits = itemEntries.some(
      (item) => item.day === occDay && overlaps(occRange, item) && item.keys.some((key) => occKeys.includes(key))
    );
    if (hits) {
      conflictingReservationIds.add(String(occ.sourceId));
      conflictSummaries.push({
        reservationId: String(occ.sourceId),
        roomCode: occ.roomCode,
        date: occ.date,
        slotNumber: occ.slotNumber,
      });
    }
  }

  if (!conflictingReservationIds.size) return;

  const reservations = await attachSession(
    RoomReservation.find({ _id: { $in: [...conflictingReservationIds] }, status: "APPROVED" })
      .populate("room", "code")
      .select("_id room date firstSlot lastSlot")
  ).lean();

  const details = reservations.length
    ? reservations.map((r) => `${r.room?.code || "Room"} on ${r.date} (slot ${r.firstSlot}${r.lastSlot !== r.firstSlot ? `–${r.lastSlot}` : ""})`).join("; ")
    : conflictSummaries.map((c) => `${c.roomCode} on ${c.date} (slot ${c.slotNumber})`).join("; ");

  throw fail(
    `Cannot publish or update timetable: cancel conflicting approved room reservation(s) first (${details}).`,
    409,
    { conflicts: reservations.length ? reservations : conflictSummaries }
  );
};

module.exports = {
  fail,
  addDays,
  cairoNow,
  nextSearchWindow,
  normalizeRoom,
  assertSlotWindowNotStarted,
  runRoomTransaction,
  getTimetableOccupiedRoomKeys,
  checkRoomEligibility,
  listRooms,
  metadata,
  findAvailableRooms,
  updateRoom,
  importRooms,
  assertNoApprovedReservationConflictsForOffering,
};
