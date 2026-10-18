const mongoose = require("mongoose");

const mandatoryCourseRemovalRequestSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    advisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Advisor",
      required: true,
    },

    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    reasonType: {
      type: String,
      enum: [
        "MAKEUP_ELIGIBILITY",
        "DEFERRAL_OVER_157_HOURS",
        "RESTRICTED_PAIR_CONFLICT",
        "OTHER",
      ],
      required: true,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
    },

    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      required: true,
      default: "PENDING",
    },

    responseNote: {
      type: String,
      trim: true,
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    decidedAt: {
      type: Date,
    },

    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

// Requirement 69: a newly recorded decision requires its response and audit
// fields. Existing legacy decisions are not revalidated as new decisions when
// an unrelated field is saved; pending requests retain their current schema.
mandatoryCourseRemovalRequestSchema.pre("validate", function () {
  if (!this.isModified("status") || !["APPROVED", "REJECTED"].includes(this.status)) return;
  if (!this.responseNote || !this.responseNote.trim() || this.responseNote.length > 2000) {
    this.invalidate("responseNote", "A response note of 1 to 2000 characters is required.");
  }
  if (!this.decidedBy) this.invalidate("decidedBy", "The deciding Coordinator is required.");
  if (!this.decidedAt) this.invalidate("decidedAt", "The decision date is required.");
});

mandatoryCourseRemovalRequestSchema.index({
  student: 1,
  status: 1,
});

mandatoryCourseRemovalRequestSchema.index({
  advisor: 1,
  status: 1,
  submittedAt: -1,
});

// Requirement 64: at most one request per student and course awaits a
// decision, so concurrent submissions cannot create duplicates. A decided
// request does not prevent a new one.
mandatoryCourseRemovalRequestSchema.index(
  { student: 1, course: 1 },
  { unique: true, partialFilterExpression: { status: "PENDING" } }
);

module.exports = mongoose.model(
  "MandatoryCourseRemovalRequest",
  mandatoryCourseRemovalRequestSchema
);
