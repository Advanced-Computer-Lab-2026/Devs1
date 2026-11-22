const mongoose = require("mongoose");

const scheduleEntrySchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },
    lectureGroupNumber: { type: Number, min: 1 },
    tutorialGroupNumber: { type: Number, min: 1 },
    labGroupNumber: { type: Number, min: 1 },
    creditHours: { type: Number, required: true, min: 0 },
    isMandatory: { type: Boolean, default: false },
    addedThroughExtraHours: { type: Boolean, default: false },
    extraHoursRequest: { type: mongoose.Schema.Types.ObjectId, ref: "ExtraHoursRequest" },
  },
  { _id: false }
);

// Requirement 60: the bachelor project has no lecture, tutorial or lab slots, so
// it is recorded on the schedule rather than as a course entry. When
// its season matches the schedule's term it uses that term's whole standard
// allowance; otherwise it is planned for the next term of that season.
// A normal student's standard schedule may hold a specific project only,
// without a course template when it was created directly for that project.
const bachelorProjectSchema = new mongoose.Schema(
  {
    season: { type: String, enum: ["WINTER", "SPRING"], required: true },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    addedAt: { type: Date, required: true },
    // The bachelor offering (project and weekly meetings) added to the draft,
    // like a course. Only possible when the project is taken in this term.
    offering: { type: mongoose.Schema.Types.ObjectId, ref: "BachelorOffering" },
    offeringAddedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    offeringAddedAt: { type: Date },
  },
  { _id: false }
);

const scheduleSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    scheduleType: {
      type: String,
      enum: ["STANDARD", "ADVISING"],
      required: true,
    },

    status: {
      type: String,
      enum: [
        "NOT_STARTED",
        "DRAFT",
        "READY_FOR_STUDENT_REVIEW",
        "CHANGE_REQUEST_PENDING",
        "PENDING_APPROVAL",
        "AWAITING_PAYMENT_CHOICE",
        "DEFERRED_TO_NEXT_INSTALLMENT",
        "READY_TO_PROCESS",
        "PROCESSED",
        "REOPENED",
      ],
      required: true,
      default: "NOT_STARTED",
    },

    standardScheduleTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
    },

    entries: {
      type: [scheduleEntrySchema],
      default: [],
    },

    registeredCreditHours: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },

    bachelorProject: { type: bachelorProjectSchema },

    version: { type: Number, required: true, default: 1, min: 1 },
    readyForStudentReviewAt: { type: Date },
    processedAt: { type: Date },
    reopenedAt: { type: Date },
    reopenReason: { type: String },
    lastUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

scheduleSchema.pre("validate", function () {
  const standardBachelor = this.scheduleType === "STANDARD" && this.bachelorProject?.offering;
  if (this.scheduleType === "STANDARD" && !this.standardScheduleTemplate && !standardBachelor) {
    this.invalidate(
      "standardScheduleTemplate",
      "A standard schedule must reference its standard schedule template."
    );
  }
  if (this.scheduleType === "ADVISING" && this.standardScheduleTemplate) {
    this.invalidate(
      "standardScheduleTemplate",
      "An advising schedule cannot reference a standard schedule template."
    );
  }
  if (this.bachelorProject && this.scheduleType === "STANDARD" &&
      (!standardBachelor || this.entries.length || this.registeredCreditHours !== 0)) {
    this.invalidate("bachelorProject", "A standard bachelor schedule needs a project offering and no course entries or registered hours.");
  }
  if (standardBachelor && (!this.bachelorProject.offeringAddedBy || !this.bachelorProject.offeringAddedAt)) {
    this.invalidate("bachelorProject", "The assigned bachelor offering needs its staff member and assignment date.");
  }
});

scheduleSchema.index(
  { student: 1, academicTerm: 1 },
  { unique: true }
);

module.exports = mongoose.model("Schedule", scheduleSchema);
