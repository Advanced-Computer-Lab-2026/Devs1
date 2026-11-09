const mongoose = require("mongoose");

const installmentDeferredChargeSchema = new mongoose.Schema(
  {
    financialRecord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinancialRecord",
      required: true,
    },

    extraHoursRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExtraHoursRequest",
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    addedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { _id: false }
);

const installmentSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
    },

    reference: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },

    dueDate: {
      type: Date,
      required: true,
    },

    baseAmount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    deferredCharges: {
      type: [installmentDeferredChargeSchema],
      default: [],
    },

    deferredChargeTotal: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    totalAmount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true }
);

installmentSchema.index({ student: 1, dueDate: 1 });
installmentSchema.index(
  { "deferredCharges.financialRecord": 1 },
  { unique: true, sparse: true }
);

installmentSchema.pre("validate", function () {
  const charges = this.deferredCharges || [];
  const financialRecordIds = charges.map((charge) => String(charge.financialRecord));
  if (new Set(financialRecordIds).size !== financialRecordIds.length) {
    this.invalidate("deferredCharges", "A deferred financial record can only be attached to an installment once.");
  }

  this.deferredChargeTotal = charges.reduce((total, charge) => total + Number(charge.amount || 0), 0);
  this.totalAmount = Number(this.baseAmount || 0) + this.deferredChargeTotal;
});

// Deferred charges confirmed before any installment exists are attached to
// the first upcoming installment as soon as one is created.
installmentSchema.pre("save", function () {
  this.$locals.wasNewForDeferredCharges = this.isNew;
});

installmentSchema.post("save", async function () {
  if (!this.$locals.wasNewForDeferredCharges) return;
  this.$locals.wasNewForDeferredCharges = false;

  const { assignPendingDeferredCharges } = require("../services/deferredChargeInstallmentService");
  const session = this.$session();
  if (session?.inTransaction()) {
    await assignPendingDeferredCharges(this.student, session);
    return;
  }

  const assignmentSession = await mongoose.startSession();
  try {
    await assignmentSession.withTransaction(async () => {
      await assignPendingDeferredCharges(this.student, assignmentSession);
    });
  } finally {
    await assignmentSession.endSession();
  }
});

module.exports = mongoose.model("Installment", installmentSchema);
