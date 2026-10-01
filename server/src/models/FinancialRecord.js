const mongoose = require("mongoose");

const financialRecordSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    extraHoursRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExtraHoursRequest",
      required: true,
    },

    recordType: {
      type: String,
      enum: ["CHARGE", "DEFERRED_CHARGE", "REFUND", "REVERSAL"],
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    settlementOption: {
      type: String,
      enum: ["WALLET", "GATEWAY", "DEFERRED"],
      required: true,
    },

    transactionReference: {
      type: String,
      trim: true,
    },

    deferredChargeReference: {
      type: String,
      trim: true,
    },

    status: {
      type: String,
      enum: [
        "PENDING",
        "PAID",
        "OUTSTANDING",
        "FAILED",
        "CANCELLED",
        "REFUNDED",
        "REVERSED",
      ],
      required: true,
    },

    relevantDate: {
      type: Date,
      required: true,
      default: Date.now,
    },

    reversedFrom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinancialRecord",
    },

    reversalReason: {
      type: String,
      trim: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

financialRecordSchema.index({
  student: 1,
  relevantDate: -1,
});

financialRecordSchema.index({
  transactionReference: 1,
});

financialRecordSchema.index({
  deferredChargeReference: 1,
});

financialRecordSchema.index({
  settlementOption: 1,
  status: 1,
  relevantDate: -1,
});

module.exports = mongoose.model(
  "FinancialRecord",
  financialRecordSchema
);
