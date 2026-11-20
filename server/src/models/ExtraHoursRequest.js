const mongoose = require("mongoose");

const extraHoursItemSchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    requestedHours: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
    },

    pricingCategory: {
      type: String,
      enum: ["REPEATED_COURSE", "NEW_COURSE"],
      required: true,
    },

    pricePerHour: {
      type: Number,
      required: true,
      min: 0,
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  {
    _id: false,
  }
);

const paymentAttemptSchema = new mongoose.Schema(
  {
    method: {
      type: String,
      enum: ["WALLET", "GATEWAY"],
      required: true,
    },

    status: {
      type: String,
      enum: ["PENDING", "SUCCESS", "FAILED", "CANCELLED"],
      required: true,
    },

    transactionReference: {
      type: String,
      trim: true,
    },

    attemptedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    _id: false,
  }
);

const extraHoursRequestSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    requestingAdvisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Advisor",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    requestedItems: {
      type: [extraHoursItemSchema],
      required: true,
      default: [],
    },

    totalRequestedHours: {
      type: Number,
      required: true,
      min: 1,
    },

    standardCreditHourAllowance: {
      type: Number,
      required: true,
      min: 0,
    },

    // Requirement 60: courses taken with the bachelor project are all extra
    // hours, because the project uses the whole standard allowance (stored as 0).
    bachelorProjectCompanion: {
      type: Boolean,
      required: true,
      default: false,
    },

    totalAllowedCreditHours: {
      type: Number,
      required: true,
      min: 0,
    },

    totalCost: {
      type: Number,
      required: true,
      min: 0,
    },

    eligibilitySnapshot: {
      academicStanding: {
        type: String,
      },

      probationStudent: {
        type: Boolean,
        required: true,
      },

      graduatingWithinOneYear: {
        type: Boolean,
        required: true,
      },

      currentCreditHours: {
        type: Number,
        required: true,
        min: 0,
      },

      resultingCreditHours: {
        type: Number,
        required: true,
        min: 0,
      },

      maximumCreditHours: {
        type: Number,
        required: true,
        min: 0,
      },

      eligible: {
        type: Boolean,
        required: true,
      },

      reasons: [
        {
          type: String,
        },
      ],
    },

    requestStatus: {
      type: String,
      enum: ["OPEN", "WITHDRAWN"],
      required: true,
      default: "OPEN",
    },

    decisionStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      required: true,
      default: "PENDING",
    },

    decisionNote: {
      type: String,
      trim: true,
      maxlength: 2000,
    },

    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    decidedAt: {
      type: Date,
    },

    settlementStatus: {
      type: String,
      enum: [
        "NONE",
        "AWAITING_PAYMENT_CHOICE",
        "PAID",
        "DEFERRED_TO_NEXT_INSTALLMENT",
        "FAILED",
        "CANCELLED",
        "REFUNDED",
      ],
      required: true,
      default: "NONE",
    },

    // Requirement 90: the student's intended settlement path. This is only an
    // intent; payment or deferred-charge confirmation records the final option.
    settlementIntent: {
      type: String,
      enum: ["PAY_NOW", "NEXT_INSTALLMENT"],
    },

    settlementOption: {
      type: String,
      enum: ["WALLET", "GATEWAY", "DEFERRED"],
    },

    paymentAttempts: {
      type: [paymentAttemptSchema],
      default: [],
    },

    deferredCharge: {
      installmentReference: {
        type: String,
        trim: true,
      },

      amount: {
        type: Number,
        min: 0,
      },

      confirmedAt: {
        type: Date,
      },

      status: {
        type: String,
        enum: ["OUTSTANDING", "REMOVED", "SETTLED"],
      },
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    withdrawnAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

extraHoursRequestSchema.index({
  student: 1,
  academicTerm: 1,
});

extraHoursRequestSchema.index({
  requestingAdvisor: 1,
  decisionStatus: 1,
});

extraHoursRequestSchema.index(
  { "paymentAttempts.transactionReference": 1 },
  {
    unique: true,
    partialFilterExpression: { "paymentAttempts.transactionReference": { $type: "string" } },
  }
);

extraHoursRequestSchema.index({
  settlementOption: 1,
  settlementStatus: 1,
});

extraHoursRequestSchema.pre("validate", function () {
  const paymentReferences = (this.paymentAttempts || [])
    .map((attempt) => attempt.transactionReference?.trim())
    .filter(Boolean);
  if (new Set(paymentReferences).size !== paymentReferences.length) {
    this.invalidate("paymentAttempts", "Each extra-hours payment attempt must have a unique transaction reference.");
  }

  const items = this.requestedItems || [];
  const itemHours = items.reduce((total, item) => total + Number(item.requestedHours || 0), 0);
  const itemCost = items.reduce((total, item) => total + Number(item.subtotal || 0), 0);
  for (const item of items) {
    const expectedPrice = item.pricingCategory === "REPEATED_COURSE" ? 1000 : 800;
    if (item.pricePerHour !== expectedPrice) {
      this.invalidate("requestedItems", "Extra-hours prices must match the course category.");
      break;
    }
    if (item.subtotal !== item.requestedHours * item.pricePerHour) {
      this.invalidate("requestedItems", "Each extra-hours subtotal must equal requested hours multiplied by its price.");
      break;
    }
  }
  if (this.totalRequestedHours !== itemHours) {
    this.invalidate("totalRequestedHours", "Total requested hours must equal the sum of the requested items.");
  }
  if (this.totalCost !== itemCost) {
    this.invalidate("totalCost", "Total cost must equal the sum of the itemized costs.");
  }
  if (this.bachelorProjectCompanion &&
      (this.standardCreditHourAllowance !== 0 || items.length > 4)) {
    this.invalidate("bachelorProjectCompanion", "A bachelor-project request has no standard allowance and at most four courses.");
  }
  if (this.eligibilitySnapshot?.eligible) {
    if (this.eligibilitySnapshot.probationStudent ||
        this.totalAllowedCreditHours > this.eligibilitySnapshot.maximumCreditHours ||
        this.totalAllowedCreditHours > 34 ||
        this.totalAllowedCreditHours < this.eligibilitySnapshot.resultingCreditHours) {
      this.invalidate("eligibilitySnapshot", "An eligible extra-hours request must satisfy the stored credit-hour limits.");
    }
  }
});

module.exports = mongoose.model(
  "ExtraHoursRequest",
  extraHoursRequestSchema
);
