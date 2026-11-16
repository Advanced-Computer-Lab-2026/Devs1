const mongoose = require("mongoose");

const slotSnapshotSchema = new mongoose.Schema(
  {
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },

    groupNumber: {
      type: Number,
      required: true,
      min: 1,
    },

    day: {
      type: String,
      required: true,
    },

    startTime: {
      type: String,
      required: true,
    },

    endTime: {
      type: String,
      required: true,
    },

    room: {
      type: String,
      required: true,
    },
  },
  {
    _id: false,
  }
);

const slotChangeRequestSchema = new mongoose.Schema(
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

    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    componentType: {
      type: String,
      enum: ["LECTURE", "TUTORIAL", "LAB"],
      required: true,
    },

    currentSlot: {
      type: slotSnapshotSchema,
      required: true,
    },

    requestedReplacementSlot: {
      type: slotSnapshotSchema,
    },

    preferenceNote: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"],
      required: true,
      default: "PENDING",
    },

    responseNote: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    decidedAt: {
      type: Date,
    },

    withdrawnAt: {
      type: Date,
    },

    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
    // save() only succeeds if nobody changed the request since it was read
    // (decisions bump __v), so a stale withdrawal cannot overwrite a decision.
    optimisticConcurrency: true,
  }
);

slotChangeRequestSchema.index({
  student: 1,
  status: 1,
});

slotChangeRequestSchema.index({
  course: 1,
  submittedAt: -1,
});

module.exports = mongoose.model(
  "SlotChangeRequest",
  slotChangeRequestSchema
);
