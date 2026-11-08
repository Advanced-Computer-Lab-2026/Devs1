const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  stateHash: { type: String, required: true, unique: true, match: /^[a-f0-9]{64}$/ },
  browserHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  verifier: { type: String, required: true, select: false, match: /^v1:/ },
  authorizationVersion: { type: Number, required: true, min: 1 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

module.exports = mongoose.model("CalendarOAuthState", schema);
