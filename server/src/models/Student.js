const mongoose = require("mongoose");

const studentSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    studentId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^\d{2}-\d{5}$/,
    },

    studentType: {
      type: String,
      enum: ["NORMAL", "ADVISING"],
      required: true,
    },

    faculty: {
      type: String,
      required: true,
      trim: true,
      default: "MET",
    },

    major: {
      type: String,
      enum: ["CS", "DMET"],
      required: true,
    },
    // GUC scale: 0.7 is the best grade; F counts as 5.0 until the course is passed.
    gpa: {
        type: Number,
        required: true,
        min: 0.7,
        max: 5,
    },
    currentSemester: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
    },

    academicStanding: {
      type: String,
      enum: ["PROBATION", "GOOD_ACADEMIC_STANDING"],
      required: true,
    },

    enrollmentStatus: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      required: true,
      default: "ACTIVE",
    },
    walletBalance: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    studyGroup: {
      type: String,
      trim: true,
    },
    advisingReasons: [
      {
        type: String,
        enum: [
          "PROBATION",
          "MORE_THAN_TWO_FAILED_COURSES",
          "UNATTENDED_COURSES",
          "UNDECLARED_MAJOR",
          "TRANSFER_STUDENT",
        ],
      },
    ],
  },
  {
    timestamps: true,
  }
);

studentSchema.index({
  studentType: 1,
  major: 1,
  currentSemester: 1,
  academicStanding: 1,
  enrollmentStatus: 1,
});

module.exports = mongoose.model("Student", studentSchema);
