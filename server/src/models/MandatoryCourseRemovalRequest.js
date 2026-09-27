const mongoose = require("mongoose");

const mandatoryCourseRemovalRequestSchema = new mongoose.Schema(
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

    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    reasonType: {
      type: String,
      enum: [
        "MAKEUP_ELIGIBILITY",
        "DEFERRAL_OVER_157_HOURS",
        "RESTRICTED_PAIR_CONFLICT",
        "OTHER",
      ],
      required: true,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
    },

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

mandatoryCourseRemovalRequestSchema.index({
  student: 1,
  status: 1,
});

mandatoryCourseRemovalRequestSchema.index({
  advisor: 1,
  status: 1,
  submittedAt: -1,
});

module.exports = mongoose.model(
  "MandatoryCourseRemovalRequest",
  mandatoryCourseRemovalRequestSchema
);
