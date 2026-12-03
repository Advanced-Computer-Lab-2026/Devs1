const mongoose = require("mongoose");
const { parseRoomCode } = require("../utils/roomCode");

const roomSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 100 },
  building: { type: String, default: null, match: /^[A-Z]$/ },
  section: { type: Number, default: null, min: 0, validate: (v) => v == null || Number.isInteger(v) },
  floor: { type: Number, default: null, min: 0, validate: (v) => v == null || Number.isInteger(v) },
  roomNumber: { type: String, default: null, match: /^\d{2}$/ },
  isActive: { type: Boolean, required: true, default: true },
  isVisibleToStudents: { type: Boolean, required: true, default: true },
}, { timestamps: true });

roomSchema.pre("validate", function () {
  Object.assign(this, parseRoomCode(this.code));
});
module.exports = mongoose.model("Room", roomSchema);
