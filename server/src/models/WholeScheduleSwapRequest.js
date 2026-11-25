const mongoose = require("mongoose");

const scheduleSnapshotEntrySchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    courseCode: { type: String, required: true },
    courseName: { type: String, required: true },
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: true,
    },
    groupMajor: { type: String, enum: ["CS", "DMET"] },
    lectureGroupNumber: { type: Number },
    tutorialGroupNumber: { type: Number },
    labGroupNumber: { type: Number },
    creditHours: { type: Number, required: true, min: 0 },
    isMandatory: { type: Boolean, default: false },
    addedThroughExtraHours: { type: Boolean, default: false },
  },
  { _id: false }
);

const desiredScheduleSnapshotSchema = new mongoose.Schema(
  {
    groupNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 999,
      validate: {
        validator: Number.isInteger,
        message: "Desired schedule group number must be an integer.",
      },
    },
    template: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
      required: true,
    },
    // Multiple students (or legacy duplicate templates) can represent the same
    // exact component assignment. Any listed template may complete this one
    // visible destination option.
    compatibleTemplates: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
    }],
    entries: {
      type: [scheduleSnapshotEntrySchema],
      required: true,
    },
    status: {
      type: String,
      enum: ["OPEN", "COMPLETED", "WITHDRAWN", "EXPIRED"],
      default: "OPEN",
      required: true,
    },
    resolutionNote: { type: String, trim: true },
    resolvedAt: Date,
  },
  { _id: false }
);

const wholeScheduleSwapRequestSchema = new mongoose.Schema(
  {
    requester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    currentTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
      required: true,
    },

    currentGroupNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 999,
      validate: {
        validator: Number.isInteger,
        message: "Current group number must be an integer.",
      },
    },

    desiredGroupNumbers: [
      {
        type: Number,
        required: true,
        min: 1,
        max: 999,
        validate: {
          validator: Number.isInteger,
          message: "Desired group numbers must be integers.",
        },
      },
    ],

    currentScheduleSnapshot: {
      type: [scheduleSnapshotEntrySchema],
      required: true,
    },

    // Captures every eligible destination template represented by the selected
    // desired groups when the request is submitted. Older requests may not have
    // this field and are handled by the read service's legacy fallback.
    desiredScheduleSnapshots: {
      type: [desiredScheduleSnapshotSchema],
      default: [],
    },

    status: {
      type: String,
      enum: ["OPEN", "COMPLETED", "WITHDRAWN", "EXPIRED"],
      required: true,
      default: "OPEN",
    },

    completedByStudent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
    },

    resultingGroupNumber: {
      type: Number,
      min: 1,
      max: 999,
      validate: {
        validator: Number.isInteger,
        message: "Resulting group number must be an integer.",
      },
    },

    resultingTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StandardScheduleTemplate",
    },

    // The exact schedule received by the requester on completion.
    resultingScheduleSnapshot: {
      type: [scheduleSnapshotEntrySchema],
      default: [],
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    completedAt: Date,
    withdrawnAt: Date,
    expiredAt: Date,
    deadlineExpiryNotifiedAt: Date,
    withdrawalNotifiedAt: Date,
    // Unlike deadline expiry, a template edit cannot be reversed by extending the deadline.
    invalidatedAt: Date,
  },
  {
    timestamps: true,
  }
);

wholeScheduleSwapRequestSchema.index({
  academicTerm: 1,
  status: 1,
  desiredGroupNumbers: 1,
});

wholeScheduleSwapRequestSchema.index(
  { requester: 1, status: 1 },
  { partialFilterExpression: { status: "OPEN" } }
);

wholeScheduleSwapRequestSchema.pre("validate", function () {
  if (!this.desiredGroupNumbers?.length) {
    this.invalidate("desiredGroupNumbers", "Select at least one desired group.");
  } else if (new Set(this.desiredGroupNumbers.map(Number)).size !== this.desiredGroupNumbers.length) {
    this.invalidate("desiredGroupNumbers", "Desired group numbers must be unique.");
  }
  if (!this.currentScheduleSnapshot?.length) {
    this.invalidate("currentScheduleSnapshot", "A swap request must include the complete current schedule snapshot.");
  }
  if (this.desiredScheduleSnapshots?.length) {
    const desiredGroups = new Set(this.desiredGroupNumbers.map(Number));
    const representedGroups = new Set();
    const templates = new Set();
    for (const snapshot of this.desiredScheduleSnapshots) {
      representedGroups.add(Number(snapshot.groupNumber));
      const template = String(snapshot.template);
      const compatibleTemplates = (snapshot.compatibleTemplates || []).map(String);
      if (
        !desiredGroups.has(Number(snapshot.groupNumber)) || templates.has(template) || !snapshot.entries?.length ||
        new Set(compatibleTemplates).size !== compatibleTemplates.length ||
        (compatibleTemplates.length && !compatibleTemplates.includes(template))
      ) {
        this.invalidate(
          "desiredScheduleSnapshots",
          "Desired schedule snapshots must be unique, complete and belong to selected desired groups."
        );
        break;
      }
      templates.add(template);
    }
    if ([...desiredGroups].some((group) => !representedGroups.has(group))) {
      this.invalidate("desiredScheduleSnapshots", "Every desired group must include a destination schedule snapshot.");
    }
  }
  if (this.status === "COMPLETED" && (
    !this.resultingTemplate || !this.resultingScheduleSnapshot?.length || !this.resultingGroupNumber
  )) {
    this.invalidate("resultingScheduleSnapshot", "A completed swap must preserve the exact resulting schedule.");
  }
  if (this.desiredScheduleSnapshots?.length && this.status === "COMPLETED") {
    const completedOptions = this.desiredScheduleSnapshots.filter((snapshot) => snapshot.status === "COMPLETED");
    if (completedOptions.length !== 1 || Number(completedOptions[0]?.groupNumber) !== Number(this.resultingGroupNumber)) {
      this.invalidate("desiredScheduleSnapshots", "A completed request must identify exactly one completed destination option.");
    }
  }
  if (this.currentGroupNumber < 1 || this.currentGroupNumber > 999) {
    this.invalidate("currentGroupNumber", "Current group number must be between 1 and 999.");
  }
});

module.exports = mongoose.model(
  "WholeScheduleSwapRequest",
  wholeScheduleSwapRequestSchema
);
