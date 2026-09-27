const mongoose = require("mongoose");

const academicRecordSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    status: {
      type: String,
      enum: [
        "CURRENT",
        "COMPLETED",
        "FAILED",
        "UNATTENDED",
        "DROPPED",
      ],
      required: true,
    },

    grade: {
      type: String,
      trim: true,
    },

    creditHours: {
      type: Number,
      required: true,
      min: 0,
    },

    attemptType: {
      type: String,
      enum: ["REGULAR", "FIRST_MAKEUP", "SECOND_MAKEUP"],
      default: "REGULAR",
    },
  },
  {
    timestamps: true,
  }
);

academicRecordSchema.index({ student: 1, academicTerm: 1 });
academicRecordSchema.index({ student: 1, course: 1 });

module.exports = mongoose.model("AcademicRecord", academicRecordSchema);