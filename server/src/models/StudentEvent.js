const mongoose = require("mongoose");

const EVENT_CATEGORIES = ["QUIZ", "EXAM", "DEADLINE", "ASSIGNMENT", "GENERAL"];
const SYNC_STATUSES = ["NOT_SYNCED", "SYNCED", "FAILED"];
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const studentEventSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      default: null,
    },
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 150,
    },
    category: {
      type: String,
      enum: EVENT_CATEGORIES,
      required: true,
      default: "GENERAL",
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    location: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },
    isAllDay: {
      type: Boolean,
      default: false,
    },
    startDate: {
      type: String,
      required: true,
      match: ISO_DATE_PATTERN,
    },
    startTime: {
      type: String,
      default: "",
      validate: {
        validator(value) {
          if (this.isAllDay) return value === "" || value === null || value === undefined;
          return TIME_PATTERN.test(value || "");
        },
        message: "Timed events require a valid HH:mm start time.",
      },
    },
    endDate: {
      type: String,
      default: "",
      validate: {
        validator(value) {
          return !value || ISO_DATE_PATTERN.test(value);
        },
        message: "End date must use YYYY-MM-DD format.",
      },
    },
    endTime: {
      type: String,
      default: "",
      validate: {
        validator(value) {
          if (!value) return true;
          return !this.isAllDay && TIME_PATTERN.test(value);
        },
        message: "End time must use HH:mm format for timed events.",
      },
    },
    startAt: {
      type: Date,
      required: true,
      index: true,
    },
    endAt: {
      type: Date,
      default: null,
    },
    reminderMinutes: {
      type: Number,
      min: 0,
      max: 40320,
      default: null,
      validate: {
        validator: (value) => value === null || value === undefined || Number.isInteger(value),
        message: "Reminder minutes must be an integer.",
      },
    },
    googleCalendarId: {
      type: String,
      trim: true,
      default: "",
    },
    googleEventId: {
      type: String,
      trim: true,
      default: "",
    },
    googleEventLink: {
      type: String,
      trim: true,
      default: "",
    },
    syncStatus: {
      type: String,
      enum: SYNC_STATUSES,
      required: true,
      default: "NOT_SYNCED",
    },
    syncError: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    lastSyncedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

studentEventSchema.index({ student: 1, startAt: 1 });
studentEventSchema.index({ user: 1, startAt: 1 });

module.exports = mongoose.model("StudentEvent", studentEventSchema);
module.exports.EVENT_CATEGORIES = EVENT_CATEGORIES;
module.exports.SYNC_STATUSES = SYNC_STATUSES;
