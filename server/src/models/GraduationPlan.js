const mongoose = require("mongoose");

const graduationPlanCourseSchema = new mongoose.Schema(
  {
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

    creditHours: {
      type: Number,
      required: true,
      min: 0,
    },

    viaExitExam: {
      type: Boolean,
      default: false,
    },

    exitExamRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExitExamRequest",
    },
  },
  {
    _id: false,
  }
);

const graduationPlanTermSchema = new mongoose.Schema(
  {
    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    totalCreditHours: {
      type: Number,
      required: true,
      min: 0,
    },

    courses: {
      type: [graduationPlanCourseSchema],
      default: [],
    },
  },
  {
    _id: false,
  }
);

const graduationPlanSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    createdByAdvisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Advisor",
      required: true,
    },

    status: {
      type: String,
      enum: ["DRAFT", "SUBMITTED", "ACCEPTED", "REJECTED", "EXIT_EXAM_APPROVED"],
      required: true,
      default: "DRAFT",
    },

    terms: {
      type: [graduationPlanTermSchema],
      default: [],
    },

    responseNote: {
      type: String,
      trim: true,
    },

    submittedAt: {
      type: Date,
    },

    decidedAt: {
      type: Date,
    },

    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    rejectionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

graduationPlanSchema.index({
  student: 1,
  status: 1,
});

graduationPlanSchema.index({
  createdByAdvisor: 1,
  status: 1,
  submittedAt: -1,
});

module.exports = mongoose.model(
  "GraduationPlan",
  graduationPlanSchema
);
