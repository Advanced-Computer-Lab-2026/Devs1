const mongoose = require("mongoose");
const {
  ALL_SLOT_NUMBERS,
  CLOSURE_REASON_TYPES,
  CLOSURE_STATUSES,
} = require("../constants/roomReservationConstants");

const maxSlot = ALL_SLOT_NUMBERS.length;

const roomClosureSchema = new mongoose.Schema({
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
  reasonType: { type: String, enum: CLOSURE_REASON_TYPES, required: true },
  reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 500 },
  status: { type: String, enum: CLOSURE_STATUSES, required: true, default: "ACTIVE", index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  cancelledAt: { type: Date, default: null },
}, { timestamps: true });

roomClosureSchema.index({ room: 1, date: 1, status: 1 });

module.exports = mongoose.model("RoomClosure", roomClosureSchema);
