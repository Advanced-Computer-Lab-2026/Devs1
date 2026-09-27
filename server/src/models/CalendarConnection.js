const mongoose = require("mongoose");

const calendarConnectionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    provider: {
      type: String,
      enum: ["GOOGLE", "MICROSOFT_OUTLOOK"],
      required: true,
    },

    providerAccountEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },

    accessToken: {
      type: String,
      required: true,
      select: false,
    },

    refreshToken: {
      type: String,
      select: false,
    },

    tokenExpiresAt: {
      type: Date,
    },

    scopes: [
      {
        type: String,
      },
    ],

    calendarId: {
      type: String,
      trim: true,
    },

    status: {
      type: String,
      enum: ["CONNECTED", "DISCONNECTED", "ERROR"],
      required: true,
      default: "CONNECTED",
    },

    connectedAt: {
      type: Date,
      default: Date.now,
    },

    lastSynchronizedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

calendarConnectionSchema.index(
  { user: 1, provider: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  "CalendarConnection",
  calendarConnectionSchema
);
