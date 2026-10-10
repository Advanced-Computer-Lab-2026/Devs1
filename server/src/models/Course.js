const mongoose = require("mongoose");
const { normalizeCourseCode } = require("../utils/courseCode");

const courseSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    creditHours: {
      type: Number,
      required: true,
      min: 0,
    },

    courseType: {
      type: String,
      enum: ["CORE", "ELECTIVE", "HUMA"],
      required: true,
    },

    faculty: {
      type: String,
      required: true,
      trim: true,
      default: "MET",
    },

    majors: [
      {
        type: String,
        enum: ["CS", "DMET"],
      },
    ],

    recommendedSemester: {
      type: Number,
      min: 1,
      max: 10,
    },

    // Overrides recommendedSemester for a major that takes the course in a
    // different semester (e.g. DMET 502: semester 5 for DMET, 7 for CS).
    majorSemesters: [
      {
        _id: false,
        major: { type: String, enum: ["CS", "DMET"], required: true },
        semester: { type: Number, min: 1, max: 10, required: true },
      },
    ],

    offeringSeasons: [
      {
        type: String,
        enum: ["WINTER", "SPRING", "SUMMER"],
      },
    ],

    lectureHours: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    tutorialHours: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    labHours: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    prerequisites: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Course",
      },
    ],
  },
  {
    timestamps: true,
  }
);

courseSchema.pre("validate", function (next) {
  if (this.code) this.code = normalizeCourseCode(this.code);
  next();
});

courseSchema.index({
  courseType: 1,
  majors: 1,
  recommendedSemester: 1,
});

module.exports = mongoose.model("Course", courseSchema);
