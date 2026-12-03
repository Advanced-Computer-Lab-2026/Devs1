const Room = require("../models/Room");
const RoomClosure = require("../models/RoomClosure");
const RoomOccupancy = require("../models/RoomOccupancy");
const RoomReservation = require("../models/RoomReservation");
const { slotsInRange } = require("../constants/roomReservationConstants");
const {
  fail,
  normalizeRoom,
  assertSlotWindowNotStarted,
  runRoomTransaction,
} = require("./roomService");

const isDuplicateKey = (error) => error && error.code === 11000;

const populateClosure = (query) =>
  query
    .populate("room", "code building section floor roomNumber roomType capacity")
    .populate("createdBy", "fullName role")
    .populate("cancelledBy", "fullName role");

const formatClosure = (doc) => {
  if (!doc) return null;
  const plain = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  if (plain.room && typeof plain.room === "object" && plain.room.code) {
    plain.room = normalizeRoom(plain.room);
  }
  return plain;
};

const listClosures = async (query) => {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.date) filter.date = query.date;
  if (query.roomId) filter.room = query.roomId;
  if (query.building) {
    const roomIds = await Room.find({ building: query.building }).distinct("_id");
    filter.room = query.roomId
      ? (roomIds.some((id) => String(id) === String(query.roomId)) ? query.roomId : { $in: [] })
      : { $in: roomIds };
  }

  const [rows, total] = await Promise.all([
    populateClosure(
      RoomClosure.find(filter)
        .sort({ date: 1, firstSlot: 1, createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
    ).lean(),
    RoomClosure.countDocuments(filter),
  ]);

  return {
    closures: rows.map(formatClosure),
    total,
    page: query.page,
    limit: query.limit,
  };
};

const createClosure = async (payload, actor) => {
  assertSlotWindowNotStarted(payload.date, payload.firstSlot);

  const closureId = await runRoomTransaction(async (session) => {
    const roomDoc = await Room.findOneAndUpdate(
      { _id: payload.roomId },
      { $inc: { bookingLockVersion: 1 } },
      { session, returnDocument: "after" }
    ).lean();
    if (!roomDoc) throw fail("Room not found.", 404);

    const slots = slotsInRange(payload.firstSlot, payload.lastSlot);
    const existingOccupancies = await RoomOccupancy.find({
      room: roomDoc._id,
      date: payload.date,
      slotNumber: { $in: slots },
    })
      .session(session)
      .lean();

    const reservationConflicts = existingOccupancies.filter((item) => item.sourceType === "RESERVATION");
    if (reservationConflicts.length) {
      const reservationIds = [...new Set(reservationConflicts.map((item) => String(item.sourceId)))];
      const conflictingReservations = await RoomReservation.find({ _id: { $in: reservationIds } })
        .populate("room", "code")
        .populate("requester", "fullName email")
        .select("_id room requester date firstSlot lastSlot purpose status")
        .session(session)
        .lean();
      throw fail(
        "Cannot add room closure: cancel the conflicting approved reservation(s) first.",
        409,
        { conflicts: conflictingReservations }
      );
    }

    const closureConflicts = existingOccupancies.filter((item) => item.sourceType === "CLOSURE");
    if (closureConflicts.length) {
      throw fail("An active closure already covers one or more of the selected slots.", 409);
    }

    const [created] = await RoomClosure.create(
      [
        {
          room: roomDoc._id,
          date: payload.date,
          firstSlot: payload.firstSlot,
          lastSlot: payload.lastSlot,
          reasonType: payload.reasonType,
          reason: payload.reason,
          status: "ACTIVE",
          createdBy: actor.id,
        },
      ],
      { session }
    );

    const occupancyDocs = slots.map((slotNumber) => ({
      room: roomDoc._id,
      roomCode: roomDoc.code,
      date: payload.date,
      slotNumber,
      sourceType: "CLOSURE",
      sourceId: created._id,
    }));

    try {
      await RoomOccupancy.insertMany(occupancyDocs, { session, ordered: true });
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw fail("Cannot add room closure: one or more selected slots are already occupied.", 409);
      }
      throw error;
    }

    return created._id;
  });

  const populated = await populateClosure(RoomClosure.findById(closureId)).lean();
  return { closure: formatClosure(populated) };
};

const cancelClosure = async (closureId, actor) => {
  await runRoomTransaction(async (session) => {
    const closure = await RoomClosure.findById(closureId).session(session);
    if (!closure) throw fail("Room closure not found.", 404);
    if (closure.status === "CANCELLED") {
      throw fail("This room closure is already cancelled.", 409);
    }

    await Room.findOneAndUpdate(
      { _id: closure.room },
      { $inc: { bookingLockVersion: 1 } },
      { session }
    );
    await RoomOccupancy.deleteMany({ sourceType: "CLOSURE", sourceId: closure._id }, { session });

    closure.status = "CANCELLED";
    closure.cancelledBy = actor.id;
    closure.cancelledAt = new Date();
    await closure.save({ session });
  });

  const populated = await populateClosure(RoomClosure.findById(closureId)).lean();
  return { closure: formatClosure(populated) };
};

module.exports = {
  listClosures,
  createClosure,
  cancelClosure,
};
