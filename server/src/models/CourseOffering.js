const mongoose = require("mongoose");
const {
  SLOT_START_TIMES,
  SLOT_END_TIMES,
  isAllowedSlotTimePair,
} = require("../constants/slotTimes");
const { isLectureRoom, isTeachingRoom } = require("../constants/roomRules");

const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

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
    // Group numbers are scoped to a major. Optional for older offerings;
    // current offering forms always provide it.
    major: { type: String, enum: ["CS", "DMET"] },
    groupNumber: { type: Number, required: true, min: 1 },
    // Tutorial groups attend the lecture group identified here. Repeated
    // tutorial rows keep the same groupNumber and parent number.
    lectureGroupNumber: { type: Number, min: 1 },
    day: { type: String, required: true, enum: DAYS, trim: true },
    startTime: {
      type: String,
      required: true,
      enum: SLOT_START_TIMES,
    },
    endTime: {
      type: String,
      required: true,
      enum: SLOT_END_TIMES,
    },
    room: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator(value) {
          return this.type === "LECTURE"
            ? isLectureRoom(value)
            : isTeachingRoom(value);
        },
        message:
          "Room must match its component: lecture rooms use H1–H20; tutorial and lab rooms use c2–c7, b1–b4, or d1–d4 with floor 1–3 and room 01–10.",
      },
    },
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

offeringGroupSchema.pre("validate", function () {
  if (this.type === "TUTORIAL" && !Number.isInteger(Number(this.lectureGroupNumber))) {
    this.invalidate("lectureGroupNumber", "Tutorial slots must belong to a lecture group.");
  }
  if (this.type !== "LECTURE" && this.frequency !== "WEEKLY") {
    this.invalidate("frequency", "Only lecture slots can be biweekly.");
  }
  if (
    this.assignedStudentCount !== undefined &&
    this.maximumCapacity !== undefined &&
    this.assignedStudentCount > this.maximumCapacity
  ) {
    this.invalidate("assignedStudentCount", "Assigned students cannot exceed maximum capacity.");
  }
  if (this.startTime && this.endTime && this.endTime <= this.startTime) {
    this.invalidate("endTime", "End time must be after start time.");
  }
  if (
    this.startTime &&
    this.endTime &&
    !isAllowedSlotTimePair(this.startTime, this.endTime)
  ) {
    this.invalidate(
      "endTime",
      "Slot times must use one of the approved timetable pairs."
    );
  }
  if (this.room) {
    const validRoom =
      this.type === "LECTURE" ? isLectureRoom(this.room) : isTeachingRoom(this.room);
    if (!validRoom) {
      this.invalidate(
        "room",
        this.type === "LECTURE"
          ? "Lecture rooms must use H1 through H20."
          : "Tutorial and lab rooms must use c2–c7, b1–b4, or d1–d4 followed by a valid floor and room number."
      );
    }
  }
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
          match: /^[^\s@]+@guc\.edu\.eg$/i,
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
