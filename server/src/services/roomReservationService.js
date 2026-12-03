const Room = require("../models/Room");
const RoomOccupancy = require("../models/RoomOccupancy");
const RoomReservation = require("../models/RoomReservation");
const User = require("../models/User");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");
const { slotsInRange } = require("../constants/roomReservationConstants");
const { roomLocationKeys } = require("../utils/roomCode");
const {
  fail,
  cairoNow,
  normalizeRoom,
  assertSlotWindowNotStarted,
  runRoomTransaction,
  getTimetableOccupiedRoomKeys,
  checkRoomEligibility,
} = require("./roomService");
const notificationService = require("./notificationService");

const isDuplicateKey = (error) => error && error.code === 11000;

const STAFF_ROLES = new Set(["COORDINATOR", "ADMINISTRATOR"]);

const populateReservation = (query) =>
  query
    .populate("room", "code building section floor roomNumber roomType capacity isActive isVisibleToStudents isBookable")
    .populate("requester", "fullName email role")
    .populate("decidedBy", "fullName role")
    .populate("cancelledBy", "fullName role");

const formatReservation = (doc) => {
  if (!doc) return null;
  const plain = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  if (plain.room && typeof plain.room === "object" && plain.room.code) {
    plain.room = normalizeRoom(plain.room);
  }
  return plain;
};

const expireOverduePendingReservations = async (extraFilter = {}, now = cairoNow()) => {
  const startedSlotsToday = SLOT_TIME_PAIRS
    .map((slot, index) => (slot.start <= now.time ? index + 1 : null))
    .filter(Boolean);
  const timeConditions = [{ date: { $lt: now.date } }];
  if (startedSlotsToday.length) {
    timeConditions.push({ date: now.date, firstSlot: { $in: startedSlotsToday } });
  }
  await RoomReservation.updateMany(
    { ...extraFilter, status: "PENDING", $or: timeConditions },
    { $set: { status: "EXPIRED" } }
  );
};

const checkLiveConflictsForReservation = async ({ room, date, firstSlot, lastSlot, session = null }) => {
  const slots = slotsInRange(firstSlot, lastSlot);
  const attachSession = (q) => (session ? q.session(session) : q);
  const [timetableOccupied, occupancies] = await Promise.all([
    getTimetableOccupiedRoomKeys({ date, firstSlot, lastSlot, session }),
    attachSession(
      RoomOccupancy.find({ room: room._id, date, slotNumber: { $in: slots } }).select("slotNumber sourceType sourceId")
    ).lean(),
  ]);
  const conflicts = [];
  if (roomLocationKeys(room.code).some((key) => timetableOccupied.has(key))) {
    conflicts.push({ type: "TIMETABLE", message: "Occupied by a published class or bachelor meeting." });
  }
  const hasClosure = occupancies.some((item) => item.sourceType === "CLOSURE");
  const hasReservation = occupancies.some((item) => item.sourceType === "RESERVATION");
  if (hasClosure) {
    conflicts.push({ type: "CLOSURE", message: "Room is closed during one or more selected slots." });
  }
  if (hasReservation) {
    conflicts.push({ type: "RESERVATION", message: "Already reserved during one or more selected slots." });
  }
  return conflicts;
};

const createReservation = async (payload, user) => {
  assertSlotWindowNotStarted(payload.date, payload.firstSlot);
  const room = await Room.findById(payload.roomId).lean();
  if (!room) throw fail("Room not found.", 404);

  const normalizedRoom = checkRoomEligibility({
    room,
    role: user.role,
    date: payload.date,
    firstSlot: payload.firstSlot,
    lastSlot: payload.lastSlot,
    attendeeCount: payload.attendeeCount,
  });

  const conflicts = await checkLiveConflictsForReservation({
    room: normalizedRoom,
    date: payload.date,
    firstSlot: payload.firstSlot,
    lastSlot: payload.lastSlot,
  });
  if (conflicts.length) {
    throw fail(conflicts[0].message, 409);
  }

  const created = await RoomReservation.create({
    requester: user.id,
    room: normalizedRoom._id,
    date: payload.date,
    firstSlot: payload.firstSlot,
    lastSlot: payload.lastSlot,
    attendeeCount: payload.attendeeCount,
    purpose: payload.purpose,
    status: "PENDING",
  });

  const requesterUser = await User.findById(user.id).select("fullName").lean();
  try {
    await notificationService.notifyStaffOnRoomReservationSubmitted({
      actorUserId: user.id,
      reservationId: created._id,
      roomCode: normalizedRoom.code,
      date: created.date,
      firstSlot: created.firstSlot,
      lastSlot: created.lastSlot,
      requesterName: requesterUser?.fullName || user.fullName,
    });
  } catch (error) {
    console.error("Failed to send reservation submission notification:", error);
  }

  const populated = await populateReservation(RoomReservation.findById(created._id)).lean();
  return {
    reservation: formatReservation(populated),
    statusNotice: "Pending approval — room not reserved",
  };
};

const listMyReservations = async (query, user) => {
  await expireOverduePendingReservations({ requester: user.id });
  const filter = { requester: user.id };
  if (query.status) filter.status = query.status;
  if (query.date) filter.date = query.date;

  const [rows, total] = await Promise.all([
    populateReservation(
      RoomReservation.find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
    ).lean(),
    RoomReservation.countDocuments(filter),
  ]);
  return {
    reservations: rows.map(formatReservation),
    total,
    page: query.page,
    limit: query.limit,
  };
};

const listAllReservations = async (query) => {
  await expireOverduePendingReservations();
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
    populateReservation(
      RoomReservation.find(filter)
        .sort({ date: 1, firstSlot: 1, createdAt: 1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
    ).lean(),
    RoomReservation.countDocuments(filter),
  ]);

  const formatted = await Promise.all(
    rows.map(async (row) => {
      const item = formatReservation(row);
      if (item.status === "PENDING" && item.room) {
        const conflicts = await checkLiveConflictsForReservation({
          room: item.room,
          date: item.date,
          firstSlot: item.firstSlot,
          lastSlot: item.lastSlot,
        });
        return { ...item, hasConflict: conflicts.length > 0, conflicts };
      }
      return { ...item, hasConflict: false, conflicts: [] };
    })
  );

  return {
    reservations: formatted,
    total,
    page: query.page,
    limit: query.limit,
  };
};

const approveReservation = async (reservationId, payload = {}, actor) => {
  await expireOverduePendingReservations({ _id: reservationId });

  const { updated, roomCode } = await runRoomTransaction(async (session) => {
    const reservation = await RoomReservation.findById(reservationId).session(session);
    if (!reservation) throw fail("Room reservation request not found.", 404);
    if (reservation.status === "EXPIRED") {
      throw fail("This reservation request has expired because the selected slot has already started.", 409);
    }
    if (reservation.status !== "PENDING") {
      throw fail("Only pending reservation requests can be approved.", 409);
    }

    assertSlotWindowNotStarted(reservation.date, reservation.firstSlot);

    // Acquire a room-level transaction write lock to serialize simultaneous approvals,
    // closures, and timetable publications for the same room.
    const roomDoc = await Room.findOneAndUpdate(
      { _id: reservation.room },
      { $inc: { bookingLockVersion: 1 } },
      { session, returnDocument: "after" }
    ).lean();
    if (!roomDoc) throw fail("Room not found.", 404);

    const requesterUser = await User.findById(reservation.requester).select("role accountStatus").session(session).lean();
    if (!requesterUser || requesterUser.accountStatus !== "ACTIVE") {
      throw fail("Cannot approve: the requester account is no longer active.", 409);
    }

    const normalizedRoom = checkRoomEligibility({
      room: roomDoc,
      role: requesterUser.role,
      date: reservation.date,
      firstSlot: reservation.firstSlot,
      lastSlot: reservation.lastSlot,
      attendeeCount: reservation.attendeeCount,
    });

    const conflicts = await checkLiveConflictsForReservation({
      room: normalizedRoom,
      date: reservation.date,
      firstSlot: reservation.firstSlot,
      lastSlot: reservation.lastSlot,
      session,
    });
    if (conflicts.length) {
      throw fail(`Cannot approve: ${conflicts[0].message}`, 409);
    }

    const occupancyDocs = slotsInRange(reservation.firstSlot, reservation.lastSlot).map((slotNumber) => ({
      room: normalizedRoom._id,
      roomCode: normalizedRoom.code,
      date: reservation.date,
      slotNumber,
      sourceType: "RESERVATION",
      sourceId: reservation._id,
    }));

    try {
      await RoomOccupancy.insertMany(occupancyDocs, { session, ordered: true });
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw fail("Cannot approve: one or more selected slots are already reserved or closed.", 409);
      }
      throw error;
    }

    reservation.status = "APPROVED";
    reservation.decidedBy = actor.id;
    reservation.decidedAt = new Date();
    reservation.decisionNote = payload.decisionNote || "";
    await reservation.save({ session });

    return { updated: reservation, roomCode: normalizedRoom.code };
  });

  try {
    await notificationService.notifyUserOnRoomReservationDecision({
      actorUserId: actor.id,
      recipientUserId: updated.requester,
      reservationId: updated._id,
      roomCode,
      date: updated.date,
      firstSlot: updated.firstSlot,
      lastSlot: updated.lastSlot,
      status: "APPROVED",
      decisionNote: updated.decisionNote,
    });
  } catch (error) {
    console.error("Failed to send reservation approval notification:", error);
  }

  const populated = await populateReservation(RoomReservation.findById(updated._id)).lean();
  return { reservation: formatReservation(populated) };
};

const rejectReservation = async (reservationId, payload, actor) => {
  await expireOverduePendingReservations({ _id: reservationId });

  const existing = await RoomReservation.findById(reservationId).populate("room", "code");
  if (!existing) throw fail("Room reservation request not found.", 404);
  if (existing.status === "EXPIRED") {
    throw fail("This reservation request has expired because the selected slot has already started.", 409);
  }
  if (existing.status !== "PENDING") {
    throw fail("Only pending reservation requests can be rejected.", 409);
  }

  const updated = await RoomReservation.findOneAndUpdate(
    { _id: reservationId, status: "PENDING" },
    {
      $set: {
        status: "REJECTED",
        decidedBy: actor.id,
        decidedAt: new Date(),
        decisionNote: payload.decisionNote,
      },
    },
    { returnDocument: "after", runValidators: true }
  );
  if (!updated) throw fail("Only pending reservation requests can be rejected.", 409);

  try {
    await notificationService.notifyUserOnRoomReservationDecision({
      actorUserId: actor.id,
      recipientUserId: updated.requester,
      reservationId: updated._id,
      roomCode: existing.room?.code || "the requested room",
      date: updated.date,
      firstSlot: updated.firstSlot,
      lastSlot: updated.lastSlot,
      status: "REJECTED",
      decisionNote: updated.decisionNote,
    });
  } catch (error) {
    console.error("Failed to send reservation rejection notification:", error);
  }

  const populated = await populateReservation(RoomReservation.findById(updated._id)).lean();
  return { reservation: formatReservation(populated) };
};

const cancelReservation = async (reservationId, payload = {}, actor) => {
  await expireOverduePendingReservations({ _id: reservationId });

  const { updated, wasApproved, cancelledByStaff, roomCode, requesterName } = await runRoomTransaction(async (session) => {
    const reservation = await RoomReservation.findById(reservationId).session(session);
    if (!reservation) throw fail("Room reservation request not found.", 404);

    const isOwner = String(reservation.requester) === String(actor.id);
    const isStaff = STAFF_ROLES.has(actor.role);
    if (!isOwner && !isStaff) {
      throw fail("You are not authorized to cancel this reservation.", 403);
    }
    if (["CANCELLED", "REJECTED", "EXPIRED"].includes(reservation.status)) {
      throw fail(`Cannot cancel a reservation that is already ${reservation.status.toLowerCase()}.`, 409);
    }
    if (!isOwner && reservation.status === "PENDING") {
      throw fail("Use reject to decline a pending reservation request.", 400);
    }
    const staffCancellation = !isOwner && isStaff;
    if (staffCancellation && !String(payload.reason || "").trim()) {
      throw fail("A cancellation reason is required when staff cancel an approved reservation.", 400);
    }

    assertSlotWindowNotStarted(reservation.date, reservation.firstSlot);

    const approvedBeforeCancel = reservation.status === "APPROVED";
    const roomDoc = await Room.findOneAndUpdate(
      { _id: reservation.room },
      { $inc: { bookingLockVersion: 1 } },
      { session, returnDocument: "after" }
    ).lean();

    if (approvedBeforeCancel) {
      await RoomOccupancy.deleteMany(
        { sourceType: "RESERVATION", sourceId: reservation._id },
        { session }
      );
    }

    reservation.status = "CANCELLED";
    reservation.cancelledBy = actor.id;
    reservation.cancelledAt = new Date();
    reservation.cancellationReason = String(payload.reason || "").trim();
    await reservation.save({ session });

    const requesterDoc = await User.findById(reservation.requester).select("fullName").session(session).lean();
    return {
      updated: reservation,
      wasApproved: approvedBeforeCancel,
      cancelledByStaff: staffCancellation,
      roomCode: roomDoc?.code || "Room",
      requesterName: requesterDoc?.fullName,
    };
  });

  if (wasApproved) {
    try {
      await notificationService.notifyOnRoomReservationCancelled({
        actorUserId: actor.id,
        requesterUserId: updated.requester,
        cancelledByStaff,
        reservationId: updated._id,
        roomCode,
        date: updated.date,
        firstSlot: updated.firstSlot,
        lastSlot: updated.lastSlot,
        reason: updated.cancellationReason,
        requesterName,
      });
    } catch (error) {
      console.error("Failed to send reservation cancellation notification:", error);
    }
  }

  const populated = await populateReservation(RoomReservation.findById(updated._id)).lean();
  return { reservation: formatReservation(populated) };
};

module.exports = {
  expireOverduePendingReservations,
  createReservation,
  listMyReservations,
  listAllReservations,
  approveReservation,
  rejectReservation,
  cancelReservation,
};
