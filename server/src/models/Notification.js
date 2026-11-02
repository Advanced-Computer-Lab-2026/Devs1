const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    type: {
      type: String,
      required: true,
      trim: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    message: {
      type: String,
      required: true,
    },

    channels: [
      {
        type: String,
        enum: ["IN_APP", "EMAIL"],
      },
    ],

    isRead: {
      type: Boolean,
      default: false,
    },

    readAt: {
      type: Date,
    },

    emailDeliveryStatus: {
      type: String,
      enum: ["NOT_REQUIRED", "PENDING", "SENDING", "SENT", "FAILED"],
      default: "NOT_REQUIRED",
    },

    // Requirement 118: a durable email outbox claim supports retries without
    // allowing two server processes to send the same warning concurrently.
    emailDeliveryAttempts: {
      type: Number,
      min: 0,
      default: 0,
      select: false,
    },

    emailDeliveryLockExpiresAt: {
      type: Date,
      select: false,
    },

    emailDeliveryRetryAt: {
      type: Date,
      select: false,
    },

    emailSentAt: {
      type: Date,
    },

    relatedEntity: {
      entityType: {
        type: String,
      },
      entityId: {
        type: mongoose.Schema.Types.ObjectId,
      },
    },

    // Requirement 121: identifies one automatic delivery (reminder round,
    // schedule or term, deadline and recipient). The unique index below makes
    // the database reject a second copy, across restarts and server instances.
    // Not returned by default; notifications without it are unaffected.
    dedupeKey: {
      type: String,
      trim: true,
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index(
  { dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $exists: true } } }
);

notificationSchema.index({
  recipient: 1,
  isRead: 1,
  createdAt: -1,
});

module.exports = mongoose.model("Notification", notificationSchema);
