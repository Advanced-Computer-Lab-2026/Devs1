const mongoose = require("mongoose");

// Only notification delivery metadata; no academic records are modified.
const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  resumeToken: mongoose.Schema.Types.Mixed,
  completedAt: Date,
}, { timestamps: true });

module.exports = mongoose.model("AdminNotificationCursor", schema);
