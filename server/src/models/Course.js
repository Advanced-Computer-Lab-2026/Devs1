const mongoose = require("mongoose");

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

courseSchema.index({
  courseType: 1,
  majors: 1,
  recommendedSemester: 1,
});

module.exports = mongoose.model("Course", courseSchema);