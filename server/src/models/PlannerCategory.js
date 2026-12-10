const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, immutable: true },
  name: { type: String, trim: true, required: true, maxlength: 60 },
  color: { type: String, required: true, match: /^#[a-f\d]{6}$/i },
  revision: { type: Number, default: 0, min: 0 },
  assignmentVersion: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
schema.index({ owner: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });
module.exports = mongoose.model("PlannerCategory", schema);
