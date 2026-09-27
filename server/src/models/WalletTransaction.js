const mongoose = require("mongoose");

const walletTransactionSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    type: {
      type: String,
      enum: ["PAYMENT_DEBIT", "REFUND_CREDIT"],
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    balanceAfterTransaction: {
      type: Number,
      required: true,
      min: 0,
    },

    extraHoursRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExtraHoursRequest",
    },

    reference: {
      type: String,
      trim: true,
    },

    description: {
      type: String,
      trim: true,
    },

    transactionDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

walletTransactionSchema.index({ student: 1, transactionDate: -1 });

module.exports = mongoose.model(
  "WalletTransaction",
  walletTransactionSchema
);