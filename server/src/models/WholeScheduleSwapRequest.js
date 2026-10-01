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
    },

    desiredGroupNumbers: [
      {
        type: Number,
        required: true,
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

module.exports = mongoose.model(
  "WholeScheduleSwapRequest",
  wholeScheduleSwapRequestSchema
);