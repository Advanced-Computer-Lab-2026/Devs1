const mongoose = require("mongoose");

const exitExamRequestSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    advisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Advisor",
      required: true,
    },

    failedCourse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },

    requestedFromGraduationPlan: Boolean,

    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      required: true,
      default: "PENDING",
    },

    responseNote: {
      type: String,
      trim: true,
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    decidedAt: {
      type: Date,
    },

    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

exitExamRequestSchema.index({
  student: 1,
  status: 1,
});

// Keep historical pending records readable even if they contain duplicates.
exitExamRequestSchema.index(
  { student: 1, failedCourse: 1 },
  { unique: true, partialFilterExpression: { status: "PENDING", requestedFromGraduationPlan: true } }
);

module.exports = mongoose.model(
  "ExitExamRequest",
  exitExamRequestSchema
);
