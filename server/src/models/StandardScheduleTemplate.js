const mongoose = require("mongoose");

const templateEntrySchema = new mongoose.Schema(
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
  },
  { _id: false }
);

const standardScheduleTemplateSchema = new mongoose.Schema(
  {
    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    major: {
      type: String,
      enum: ["CS", "DMET"],
      required: true,
    },

    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
    },

    studyGroup: {
      type: String,
      required: true,
      trim: true,
    },

    groupNumber: {
      type: Number,
      required: true,
      min: 1,
    },

    courses: {
      type: [templateEntrySchema],
      default: [],
    },

    name: {
      type: String,
      trim: true,
    },

    registeredCreditHours: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },

    publicationStatus: {
      type: String,
      enum: ["DRAFT", "PUBLISHED"],
      required: true,
      default: "DRAFT",
    },
  },
  {
    timestamps: true,
  }
);

standardScheduleTemplateSchema.index(
  {
    academicTerm: 1,
    major: 1,
    semester: 1,
    studyGroup: 1,
    groupNumber: 1,
  },
  { unique: true }
);

standardScheduleTemplateSchema.index({
  academicTerm: 1,
  major: 1,
  semester: 1,
  publicationStatus: 1,
});

standardScheduleTemplateSchema.pre("validate", function () {
  const seenCourses = new Set();
  let totalCreditHours = 0;
  for (const entry of this.courses || []) {
    const courseId = String(entry.course);
    if (seenCourses.has(courseId)) {
      this.invalidate("courses", "A standard schedule template cannot contain the same course more than once.");
    }
    seenCourses.add(courseId);
    totalCreditHours += Number(entry.creditHours || 0);
  }
  if (Number(this.registeredCreditHours || 0) !== totalCreditHours) {
    this.invalidate(
      "registeredCreditHours",
      "Registered credit hours must equal the sum of the template courses."
    );
  }
});

module.exports = mongoose.model(
  "StandardScheduleTemplate",
  standardScheduleTemplateSchema
);
