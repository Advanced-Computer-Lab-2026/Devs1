const mongoose = require("mongoose");
const { parseRoomCode } = require("../utils/roomCode");
const {
  ROOM_TYPES,
  WEEKDAYS,
  DEFAULT_ALLOWED_DAYS,
  ALL_SLOT_NUMBERS,
  inferRoomDefaults,
} = require("../constants/roomReservationConstants");

const isValidAllowedDays = (days) =>
  Array.isArray(days) &&
  days.every((day) => WEEKDAYS.includes(day)) &&
  new Set(days).size === days.length;

const isValidAllowedSlots = (slots) =>
  Array.isArray(slots) &&
  slots.every((slot) => Number.isInteger(slot) && ALL_SLOT_NUMBERS.includes(slot)) &&
  new Set(slots).size === slots.length;

const roomSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 100 },
  building: { type: String, default: null, match: /^[A-Z]$/ },
  section: { type: Number, default: null, min: 0, validate: (v) => v == null || Number.isInteger(v) },
  floor: { type: Number, default: null, min: 0, validate: (v) => v == null || Number.isInteger(v) },
  roomNumber: { type: String, default: null, match: /^\d{2}$/ },
  roomType: { type: String, enum: ROOM_TYPES, required: true, default: "CLASSROOM" },
  capacity: {
    type: Number,
    default: 30,
    min: 1,
    max: 2000,
    validate: {
      validator: (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 2000),
      message: "Room capacity must be a positive whole number.",
    },
  },
  isActive: { type: Boolean, required: true, default: true },
  isVisibleToStudents: { type: Boolean, required: true, default: true },
  isBookable: { type: Boolean, required: true, default: true },
  allowedDays: {
    type: [String],
    default: () => [...DEFAULT_ALLOWED_DAYS],
    validate: {
      validator: isValidAllowedDays,
      message: "Allowed days must be unique valid weekday names.",
    },
  },
  allowedSlots: {
    type: [Number],
    default: () => [...ALL_SLOT_NUMBERS],
    validate: {
      validator: isValidAllowedSlots,
      message: "Allowed slots must be unique integers between 1 and 5.",
    },
  },
  // Internal counter touched inside MongoDB transactions to serialize competing
  // reservation approvals, closures, and timetable publications for this room.
  bookingLockVersion: { type: Number, default: 0, select: false },
}, { timestamps: true });

roomSchema.pre("validate", function () {
  Object.assign(this, parseRoomCode(this.code));
  if (this.isNew) {
    const inferred = inferRoomDefaults(this.code);
    if (!this.isModified("roomType")) this.roomType = inferred.roomType;
    if (!this.isModified("capacity")) this.capacity = inferred.capacity;
  }
});

module.exports = mongoose.model("Room", roomSchema);
