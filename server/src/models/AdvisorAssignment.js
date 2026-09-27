const mongoose = require("mongoose");

const advisorAssignmentSchema = new mongoose.Schema(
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

    status: {
      type: String,
      enum: ["ACTIVE", "ENDED"],
      required: true,
      default: "ACTIVE",
    },

    assignedAt: {
      type: Date,
      default: Date.now,
    },

    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    endedAt: {
      type: Date,
    },

    endedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

// One active advisor assignment per advising student.
advisorAssignmentSchema.index(
  { student: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "ACTIVE" },
  }
);

module.exports = mongoose.model(
  "AdvisorAssignment",
  advisorAssignmentSchema
);