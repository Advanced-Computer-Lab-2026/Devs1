const mongoose = require("mongoose");

const scheduleEntrySchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },
    lectureGroupNumber: { type: Number, min: 1 },
    tutorialGroupNumber: { type: Number, min: 1 },
    labGroupNumber: { type: Number, min: 1 },
    creditHours: { type: Number, required: true, min: 0 },
    isMandatory: { type: Boolean, default: false },
    addedThroughExtraHours: { type: Boolean, default: false },
  },
  { _id: false }
);

const scheduleSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    scheduleType: {
      type: String,
      enum: ["STANDARD", "ADVISING"],
      required: true,
    },

    status: {
      type: String,
      enum: [
        "NOT_STARTED",
        "DRAFT",
        "READY_FOR_STUDENT_REVIEW",
        "CHANGE_REQUEST_PENDING",
        "PENDING_APPROVAL",
        "AWAITING_PAYMENT_CHOICE",
        "DEFERRED_TO_NEXT_INSTALLMENT",
        "READY_TO_PROCESS",
        "PROCESSED",
        "REOPENED",
      ],
      required: true,
      default: "NOT_STARTED",
    },

    standardScheduleTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
    },

    entries: {
      type: [scheduleEntrySchema],
      default: [],
    },

    registeredCreditHours: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },

    version: { type: Number, required: true, default: 1, min: 1 },
    readyForStudentReviewAt: { type: Date },
    processedAt: { type: Date },
    reopenedAt: { type: Date },
    reopenReason: { type: String },
    lastUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

scheduleSchema.pre("validate", function () {
  if (this.scheduleType === "STANDARD" && !this.standardScheduleTemplate) {
    this.invalidate(
      "standardScheduleTemplate",
      "A standard schedule must reference its standard schedule template."
    );
  }
  if (this.scheduleType === "ADVISING" && this.standardScheduleTemplate) {
    this.invalidate(
      "standardScheduleTemplate",
      "An advising schedule cannot reference a standard schedule template."
    );
  }
});

scheduleSchema.index(
  { student: 1, academicTerm: 1 },
  { unique: true }
);

module.exports = mongoose.model("Schedule", scheduleSchema);
