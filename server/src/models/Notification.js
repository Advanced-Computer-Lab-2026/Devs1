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
      enum: ["NOT_REQUIRED", "PENDING", "SENT", "FAILED"],
      default: "NOT_REQUIRED",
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
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({
  recipient: 1,
  isRead: 1,
  createdAt: -1,
});

module.exports = mongoose.model("Notification", notificationSchema);