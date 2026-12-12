const mongoose = require("mongoose");
const { ALL_SLOT_NUMBERS, OCCUPANCY_SOURCE_TYPES } = require("../constants/roomReservationConstants");

const roomOccupancySchema = new mongoose.Schema({
  room: { type: mongoose.Schema.Types.ObjectId, ref: "Room", required: true },
  roomCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 100 },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  slotNumber: {
    type: Number,
    required: true,
    min: 1,
    max: ALL_SLOT_NUMBERS.length,
    validate: { validator: Number.isInteger, message: "Slot number must be a whole number." },
  },
  sourceType: { type: String, enum: OCCUPANCY_SOURCE_TYPES, required: true },
  sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
}, { timestamps: true });

roomOccupancySchema.index({ room: 1, date: 1, slotNumber: 1 }, { unique: true });
roomOccupancySchema.index({ sourceType: 1, sourceId: 1 });
roomOccupancySchema.index({ date: 1, slotNumber: 1 });
roomOccupancySchema.index({ sourceType: 1, date: 1, room: 1 });

module.exports = mongoose.model("RoomOccupancy", roomOccupancySchema);
