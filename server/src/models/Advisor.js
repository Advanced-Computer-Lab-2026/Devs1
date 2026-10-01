const mongoose = require("mongoose");

const advisorSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    advisingSystemStatus: {
      type: String,
      enum: ["ACTIVE", "REMOVED"],
      required: true,
      default: "ACTIVE",
    },

    addedAt: {
      type: Date,
      default: Date.now,
    },

    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    removedAt: {
      type: Date,
    },

    removedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Advisor", advisorSchema);