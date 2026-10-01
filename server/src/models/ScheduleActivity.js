const mongoose = require("mongoose");

const scheduleActivitySchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    schedule: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Schedule",
      required: true,
    },

    action: {
      type: String,
      enum: ["PROCESSED", "REOPENED"],
      required: true,
    },

    scheduleVersion: {
      type: Number,
      required: true,
      min: 1,
    },

    staff: {
      user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },

      fullName: {
        type: String,
        required: true,
      },

      email: {
        type: String,
        required: true,
        lowercase: true,
      },

      role: {
        type: String,
        enum: ["ADVISOR", "COORDINATOR", "ADMINISTRATOR"],
        required: true,
      },
    },

    reopeningReason: {
      type: String,
      trim: true,
    },

    occurredAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

scheduleActivitySchema.index({
  student: 1,
  occurredAt: -1,
});

scheduleActivitySchema.index({
  action: 1,
  occurredAt: -1,
});

scheduleActivitySchema.index({
  "staff.fullName": 1,
});

scheduleActivitySchema.index({
  "staff.email": 1,
});

module.exports = mongoose.model(
  "ScheduleActivity",
  scheduleActivitySchema
);
