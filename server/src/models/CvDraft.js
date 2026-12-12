const mongoose = require("mongoose");

const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const endDateIsAfterStart = function (value) {
  return !isIsoDate(this.startDate) || !isIsoDate(value) || value >= this.startDate;
};
const isHttpUrl = (value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
};
const maxItems = (max, label) => ({ validator: (values) => values.length <= max, message: `${label} cannot contain more than ${max} items.` });

const entrySchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 160, default: "" },
  organization: { type: String, trim: true, maxlength: 160, default: "" },
  location: { type: String, trim: true, maxlength: 160, default: "" },
  startDate: { type: String, trim: true, maxlength: 40, default: "" },
  endDate: { type: String, trim: true, maxlength: 40, default: "", validate: { validator: endDateIsAfterStart, message: "End date must be on or after start date." } },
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
  endDate: { type: String, trim: true, maxlength: 40, default: "", validate: { validator: endDateIsAfterStart, message: "End date must be on or after start date." } },
}, { _id: true });

const cvDraftSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
  title: { type: String, trim: true, required: true, minlength: 1, maxlength: 100, default: "Untitled CV", set: (value) => typeof value === "string" && !value.trim() ? "Untitled CV" : value },
  contact: {
    fullName: { type: String, trim: true, maxlength: 160, default: "" },
    email: { type: String, trim: true, maxlength: 254, default: "", validate: { validator: (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), message: "Enter a valid email address." } },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    location: { type: String, trim: true, maxlength: 160, default: "" },
    website: { type: String, trim: true, maxlength: 300, default: "", validate: { validator: isHttpUrl, message: "Enter a valid http or https URL." } },
    linkedIn: { type: String, trim: true, maxlength: 300, default: "", validate: { validator: isHttpUrl, message: "Enter a valid http or https URL." } },
    github: { type: String, trim: true, maxlength: 300, default: "", validate: { validator: isHttpUrl, message: "Enter a valid http or https URL." } },
  },
  summary: { type: String, trim: true, maxlength: 3000, default: "" },
  education: { type: [entrySchema], default: [], validate: maxItems(30, "Education") },
  experience: { type: [entrySchema], default: [], validate: maxItems(30, "Experience") },
  projects: { type: [projectEntrySchema], default: [], validate: maxItems(30, "Projects") },
  skills: { type: [{ type: String, trim: true, maxlength: 100 }], default: [], validate: maxItems(100, "Skills") },
  certifications: { type: [entrySchema], default: [], validate: maxItems(30, "Certifications") },
  languages: { type: [{ type: String, trim: true, maxlength: 100 }], default: [], validate: maxItems(50, "Languages") },
  activities: { type: [entrySchema], default: [], validate: maxItems(30, "Activities") },
}, { timestamps: true });

cvDraftSchema.index({ student: 1, updatedAt: -1 });

module.exports = mongoose.model("CvDraft", cvDraftSchema);
