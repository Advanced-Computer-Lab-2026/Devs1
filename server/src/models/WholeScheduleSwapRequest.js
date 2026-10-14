const mongoose = require("mongoose");

const scheduleSnapshotEntrySchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    courseCode: { type: String, required: true },
    courseName: { type: String, required: true },
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },
    lectureGroupNumber: { type: Number },
    tutorialGroupNumber: { type: Number },
    labGroupNumber: { type: Number },
    creditHours: { type: Number, required: true, min: 0 },
    isMandatory: { type: Boolean, default: false },
    addedThroughExtraHours: { type: Boolean, default: false },
  },
  { _id: false }
);

const wholeScheduleSwapRequestSchema = new mongoose.Schema(
  {
    requester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    currentTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
      required: true,
    },

    currentGroupNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 999,
      validate: {
        validator: Number.isInteger,
        message: "Current group number must be an integer.",
      },
    },

    desiredGroupNumbers: [
      {
        type: Number,
        required: true,
        min: 1,
        max: 999,
        validate: {
          validator: Number.isInteger,
          message: "Desired group numbers must be integers.",
        },
      },
    ],

    currentScheduleSnapshot: {
      type: [scheduleSnapshotEntrySchema],
      required: true,
    },

    status: {
      type: String,
      enum: ["OPEN", "COMPLETED", "WITHDRAWN", "EXPIRED"],
      required: true,
      default: "OPEN",
    },

    completedByStudent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
    },

    resultingGroupNumber: {
      type: Number,
      min: 1,
      max: 999,
      validate: {
        validator: Number.isInteger,
        message: "Resulting group number must be an integer.",
      },
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    completedAt: Date,
    withdrawnAt: Date,
    expiredAt: Date,
  },
  {
    timestamps: true,
  }
);

wholeScheduleSwapRequestSchema.index({
  academicTerm: 1,
  status: 1,
  desiredGroupNumbers: 1,
});

wholeScheduleSwapRequestSchema.index(
  { requester: 1, status: 1 },
  { partialFilterExpression: { status: "OPEN" } }
);

wholeScheduleSwapRequestSchema.pre("validate", function () {
  if (!this.desiredGroupNumbers?.length) {
    this.invalidate("desiredGroupNumbers", "Select at least one desired group.");
  } else if (new Set(this.desiredGroupNumbers.map(Number)).size !== this.desiredGroupNumbers.length) {
    this.invalidate("desiredGroupNumbers", "Desired group numbers must be unique.");
  }
  if (!this.currentScheduleSnapshot?.length) {
    this.invalidate("currentScheduleSnapshot", "A swap request must include the complete current schedule snapshot.");
  }
  if (this.currentGroupNumber < 1 || this.currentGroupNumber > 999) {
    this.invalidate("currentGroupNumber", "Current group number must be between 1 and 999.");
  }
});

module.exports = mongoose.model(
  "WholeScheduleSwapRequest",
  wholeScheduleSwapRequestSchema
);
