const mongoose = require("mongoose");
const { DateTime } = require("luxon");

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, immutable: true },
  title: { type: String, trim: true, required: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 4000, default: "" },
  dueDate: { type: String, default: null, validate: value => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid) },
  category: { type: mongoose.Schema.Types.ObjectId, ref: "PlannerCategory", default: null },
  durationMinutes: { type: Number, default: 60, min: 15, max: 1440, validate: value => Number.isInteger(value) && value % 15 === 0 },
  scheduledStart: { type: Date, default: null },
  completed: { type: Boolean, default: false },
  revision: { type: Number, default: 0, min: 0 },
  requestId: { type: String, required: true, immutable: true },
}, { timestamps: true });
schema.index({ owner: 1, requestId: 1 }, { unique: true });
schema.index({ owner: 1, completed: 1, scheduledStart: 1 });
module.exports = mongoose.model("PlannerTask", schema);
