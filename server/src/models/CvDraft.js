const mongoose = require("mongoose");

const entrySchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 160, default: "" },
  organization: { type: String, trim: true, maxlength: 160, default: "" },
  location: { type: String, trim: true, maxlength: 160, default: "" },
  startDate: { type: String, trim: true, maxlength: 40, default: "" },
  endDate: { type: String, trim: true, maxlength: 40, default: "" },
  description: { type: String, trim: true, maxlength: 3000, default: "" },
}, { _id: true });

const projectEntrySchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 160, default: "" },
  toolsUsed: { type: String, trim: true, maxlength: 500, default: "" },
  skills: { type: String, trim: true, maxlength: 1000, default: "" },
  description: { type: String, trim: true, maxlength: 3000, default: "" },
  // Keep previously stored generic project fields readable until users replace them.
  organization: { type: String, trim: true, maxlength: 160, default: "" },
  location: { type: String, trim: true, maxlength: 160, default: "" },
  startDate: { type: String, trim: true, maxlength: 40, default: "" },
  endDate: { type: String, trim: true, maxlength: 40, default: "" },
}, { _id: true });

const cvDraftSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
  title: { type: String, trim: true, required: true, minlength: 1, maxlength: 100 },
  contact: {
    fullName: { type: String, trim: true, maxlength: 160, default: "" },
    email: { type: String, trim: true, maxlength: 254, default: "" },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    location: { type: String, trim: true, maxlength: 160, default: "" },
    website: { type: String, trim: true, maxlength: 300, default: "" },
    linkedIn: { type: String, trim: true, maxlength: 300, default: "" },
  },
  summary: { type: String, trim: true, maxlength: 3000, default: "" },
  education: { type: [entrySchema], default: [] },
  experience: { type: [entrySchema], default: [] },
  projects: { type: [projectEntrySchema], default: [] },
  skills: { type: [String], default: [] },
  certifications: { type: [entrySchema], default: [] },
  languages: { type: [String], default: [] },
  activities: { type: [entrySchema], default: [] },
}, { timestamps: true });

cvDraftSchema.index({ student: 1, updatedAt: -1 });

module.exports = mongoose.model("CvDraft", cvDraftSchema);
