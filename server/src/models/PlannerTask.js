const mongoose = require("mongoose");
const { DateTime } = require("luxon");

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, immutable: true },
  title: { type: String, trim: true, required: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 4000, default: "" },
  dueDate: { type: String, default: null, validate: value => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid) },
  category: { type: mongoose.Schema.Types.ObjectId, ref: "PlannerCategory", default: null },
  durationMinutes: { type: Number, default: null, min: 15, max: 1440, validate: value => value === null || (Number.isInteger(value) && value % 15 === 0) },
  scheduledDate: { type: String, default: null, validate: value => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid) },
  scheduledTime: { type: String, default: null, validate: value => value === null || /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(value) },
  scheduledStart: { type: Date, default: null },
  completed: { type: Boolean, default: false },
  completedAt: { type: Date, default: null, validate: { validator: value => value === null || value.getTime() <= DateTime.now().toMillis(), message: "Completion time cannot be in the future." } },
  revision: { type: Number, default: 0, min: 0 },
  requestId: { type: String, required: true, immutable: true },
}, { timestamps: true });
schema.pre("validate", function () {
  if (!this.completed) this.completedAt = null;
  else if (this.isNew) this.completedAt ??= DateTime.now().toJSDate();
  else if (this.isModified("completed") && !this.isModified("completedAt")) this.completedAt = DateTime.now().toJSDate();
  if (this.scheduledStart && (this.scheduledDate || this.scheduledTime)) {
    const local = this.scheduledDate && this.scheduledTime ? `${this.scheduledDate}T${this.scheduledTime}` : null;
    const expected = local && DateTime.fromISO(local, { zone: "Africa/Cairo" });
    if (!expected || !expected.isValid || expected.toFormat("yyyy-LL-dd'T'HH:mm") !== local || expected.toMillis() !== this.scheduledStart.getTime()) {
      this.invalidate("scheduledStart", "The calendar start must match the recorded date and time.");
    }
  }
  if (!this.completed && ((this.scheduledStart && this.durationMinutes === null) ||
    (this.scheduledTime && (!this.scheduledDate || !this.scheduledStart || this.durationMinutes === null)))) {
    this.invalidate("scheduledStart", "A scheduled task needs a date, time and duration.");
  }
});
schema.index({ owner: 1, requestId: 1 }, { unique: true });
schema.index({ owner: 1, completed: 1, scheduledStart: 1 });
module.exports = mongoose.model("PlannerTask", schema);
