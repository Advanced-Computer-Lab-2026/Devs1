const mongoose = require("mongoose");
const { ALL_SLOT_NUMBERS, RESERVATION_STATUSES } = require("../constants/roomReservationConstants");

const maxSlot = ALL_SLOT_NUMBERS.length;

const roomReservationSchema = new mongoose.Schema({
  requester: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  room: { type: mongoose.Schema.Types.ObjectId, ref: "Room", required: true, index: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
  firstSlot: {
    type: Number,
    required: true,
    min: 1,
    max: maxSlot,
    validate: { validator: Number.isInteger, message: "First slot must be a whole number." },
  },
  lastSlot: {
    type: Number,
    required: true,
    min: 1,
    max: maxSlot,
    validate: [
      { validator: Number.isInteger, message: "Last slot must be a whole number." },
      {
        validator(value) {
          return this.firstSlot == null || value >= this.firstSlot;
        },
        message: "Last slot must be greater than or equal to first slot.",
      },
    ],
  },
  attendeeCount: {
    type: Number,
    required: true,
    min: 1,
    max: 2000,
    validate: { validator: Number.isInteger, message: "Attendee count must be a positive whole number." },
  },
  purpose: { type: String, required: true, trim: true, minlength: 3, maxlength: 500 },
  status: { type: String, enum: RESERVATION_STATUSES, required: true, default: "PENDING", index: true },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  decidedAt: { type: Date, default: null },
  decisionNote: { type: String, trim: true, maxlength: 500, default: "" },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  cancelledAt: { type: Date, default: null },
  cancellationReason: { type: String, trim: true, maxlength: 500, default: "" },
}, { timestamps: true });

roomReservationSchema.index({ room: 1, date: 1, status: 1 });
roomReservationSchema.index({ requester: 1, createdAt: -1 });
roomReservationSchema.index({ status: 1, date: 1, firstSlot: 1 });

module.exports = mongoose.model("RoomReservation", roomReservationSchema);
