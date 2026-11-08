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
      required() { return (this.status || this.get?.("status")) === "CONNECTED"; },
      select: false,
      match: /^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/,
    },

    refreshToken: {
      type: String,
      select: false,
      match: /^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/,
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
    authorizationVersion: { type: Number, default: 0, min: 0 },
    syncOwner: { type: String, select: false },
    syncLockUntil: { type: Date, select: false },
  },
  {
    timestamps: true,
    toJSON: { transform(_doc, value) {
      delete value.accessToken;
      delete value.refreshToken;
      delete value.syncOwner;
      delete value.syncLockUntil;
      return value;
    } },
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
