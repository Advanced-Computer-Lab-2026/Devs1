const mongoose = require("mongoose");

const offeringGroupSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["LECTURE", "TUTORIAL", "LAB"],
      required: true,
    },
    frequency: {
      type: String,
      enum: ["WEEKLY", "BIWEEKLY"],
      default: "WEEKLY",
    },
    groupNumber: { type: Number, required: true, min: 1 },
    // Tutorial groups attend the lecture group identified here. Repeated
    // tutorial rows keep the same groupNumber and parent number.
    lectureGroupNumber: { type: Number, min: 1 },
    day: { type: String, required: true, trim: true },
    startTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    endTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    room: { type: String, required: true, trim: true },
    maximumCapacity: { type: Number, required: true, min: 0 },
    assignedStudentCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  { _id: true }
);

offeringGroupSchema.virtual("remainingCapacity").get(function () {
  return Math.max(0, this.maximumCapacity - this.assignedStudentCount);
});

const courseOfferingSchema = new mongoose.Schema(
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

    instructors: [
      {
        fullName: { type: String, required: true, trim: true },
        email: {
          type: String,
          required: true,
          trim: true,
          lowercase: true,
        },
        role: { type: String, enum: ["DOCTOR", "TA"], default: "DOCTOR" },
      },
    ],

    eligibleGroups: [
      {
        major: {
          type: String,
          enum: ["CS", "DMET"],
          required: true,
        },

        semester: {
          type: Number,
          min: 1,
          max: 10,
          required: true,
        },

        studyGroup: {
          type: String,
          required: true,
          trim: true,
        },
      },
    ],

    publicationStatus: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "UNPUBLISHED", "CANCELLED"],
      required: true,
      default: "DRAFT",
    },

    groups: {
      type: [offeringGroupSchema],
      default: [],
    },

    conflictFlags: [
      {
        type: String,
        enum: ["ROOM_CONFLICT", "INSTRUCTOR_CONFLICT", "OTHER"],
      },
    ],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

courseOfferingSchema.index(
  { course: 1, academicTerm: 1 },
  { unique: true }
);

module.exports = mongoose.model("CourseOffering", courseOfferingSchema);
