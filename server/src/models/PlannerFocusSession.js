const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, immutable: true },
  task: { type: mongoose.Schema.Types.ObjectId, ref: "PlannerTask", required: true, immutable: true },
  taskTitle: { type: String, required: true, maxlength: 160 },
  requestId: { type: String, required: true, immutable: true },
  status: { type: String, enum: ["RUNNING", "PAUSED", "REVIEW", "FINISHED"], default: "RUNNING" },
  open: { type: Boolean, default: true },
  durationMinutes: { type: Number, required: true, min: 1, max: 1440, validate: Number.isInteger },
  totalBreakMinutes: { type: Number, default: null, min: 0, max: 1435, validate: value => value === null || (Number.isInteger(value) && value % 5 === 0) },
  breakCount: { type: Number, default: null, min: 0, max: 143, validate: value => value === null || Number.isInteger(value) },
  workMinutes: { type: Number, default: null, min: 1, max: 1440, validate: function (value) {
    return value === null || (Number.isInteger(value) && ((typeof this.isModified === "function" && !this.isNew && !this.isModified("workMinutes")) || value % 5 === 0));
  } },
  breakMinutes: { type: Number, default: null, min: 0, max: 1440, validate: function (value) {
    return value === null || (Number.isInteger(value) && ((typeof this.isModified === "function" && !this.isNew && !this.isModified("breakMinutes")) || value % 5 === 0));
  } },
  remainingMs: { type: Number, required: true, min: 0, max: 86400000, validate: Number.isInteger },
  elapsedMs: { type: Number, default: 0, min: 0, max: 86400000, validate: Number.isInteger },
  runStartedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  outcome: { type: String, enum: ["COMPLETE", "LATER", "SCHEDULE", null], default: null },
  revision: { type: Number, default: 0, min: 0, validate: Number.isInteger },
}, { timestamps: true });
schema.pre("validate", async function () {
  const settingsChanged = this.isNew || ["durationMinutes", "workMinutes", "breakMinutes", "totalBreakMinutes", "breakCount"].some(field => this.isModified(field));
  if (this.breakCount !== null || this.totalBreakMinutes !== null) {
    const { ratioSegments } = await import("../../../shared/pomodoroPlan.mjs");
    const plan = ratioSegments(this.durationMinutes, this.totalBreakMinutes, this.breakCount);
    if (this.workMinutes !== null || this.breakMinutes !== null || !plan.length) {
      this.invalidate("breakCount", "Choose a ratio and break count that fit the task duration in five-minute blocks.");
    }
    if (settingsChanged && (this.durationMinutes === 15 ? this.breakCount !== 0 : plan.some(segment => segment.kind === "WORK" && segment.endMs - segment.startMs < 25 * 60000))) this.invalidate("breakCount", "15-minute tasks have no breaks. Longer tasks need at least 25 minutes per work period.");
  } else if (settingsChanged && this.workMinutes !== null) {
    if (this.breakMinutes === 0 && this.workMinutes !== this.durationMinutes) this.invalidate("workMinutes", "With no breaks, work time must equal the full task duration.");
    if (this.durationMinutes === 15 && (this.workMinutes !== 15 || this.breakMinutes !== 0)) this.invalidate("workMinutes", "15-minute tasks have no breaks.");
    if (this.durationMinutes > 15 && this.workMinutes < 25) this.invalidate("workMinutes", "Work periods must be at least 25 minutes.");
  }
  if ((this.workMinutes === null) !== (this.breakMinutes === null)) {
    this.invalidate("workMinutes", "Set both work and break periods.");
  }
  // Existing sessions keep working; enforce the budget on new or changed settings.
  if ((this.isNew || this.isModified("workMinutes") || this.isModified("breakMinutes") || this.isModified("durationMinutes")) &&
    this.workMinutes !== null && this.breakMinutes !== null && this.workMinutes + this.breakMinutes > this.durationMinutes) {
    this.invalidate("workMinutes", "Work and break times together cannot exceed the task duration.");
  }
  if (this.open !== (this.status !== "FINISHED") || (this.status === "RUNNING") !== Boolean(this.runStartedAt) ||
    (this.status === "FINISHED") !== Boolean(this.outcome) || this.elapsedMs + this.remainingMs !== this.durationMinutes * 60000) {
    this.invalidate("status", "Check the focus session state.");
  }
});
schema.index({ owner: 1, open: 1 }, { unique: true, partialFilterExpression: { open: true } });
schema.index({ owner: 1, requestId: 1 }, { unique: true });
schema.index({ owner: 1, endedAt: -1 });
module.exports = mongoose.model("PlannerFocusSession", schema);
