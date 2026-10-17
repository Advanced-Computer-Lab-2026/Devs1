const mongoose = require("mongoose");
const { SLOT_START_TIMES, SLOT_END_TIMES, isAllowedSlotTimePair } = require("../constants/slotTimes");

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const MAX_MEETINGS_PER_WEEK = 5;

// Requirement 60: a weekly meeting with the supervising doctor. Meetings use
// the same days and approved slot times as course offering groups.
const meetingSchema = new mongoose.Schema(
  {
    day: { type: String, required: true, enum: DAYS },
    startTime: { type: String, required: true, enum: SLOT_START_TIMES },
    endTime: { type: String, required: true, enum: SLOT_END_TIMES },
    location: { type: String, trim: true, maxlength: 100 },
  },
  { _id: false }
);

// Requirement 60: a bachelor project offered in one Winter or Spring term. Like
// a course offering it is published before it can be chosen, but it has
// weekly meetings instead of lectures, tutorials and labs, and room for
// exactly one student, whose draft holds it.
const bachelorOfferingSchema = new mongoose.Schema(
  {
    bachelorProject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BachelorProject",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    meetings: {
      type: [meetingSchema],
      default: [],
    },

    publicationStatus: {
      type: String,
      enum: ["DRAFT", "PUBLISHED"],
      required: true,
      default: "DRAFT",
    },

    assignedStudent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      default: null,
    },

    assignedAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

bachelorOfferingSchema.pre("validate", function () {
  const meetings = this.meetings || [];
  if (meetings.length < 1 || meetings.length > MAX_MEETINGS_PER_WEEK) {
    this.invalidate("meetings", `A bachelor offering needs 1 to ${MAX_MEETINGS_PER_WEEK} meetings per week.`);
  }
  const seen = new Set();
  for (const meeting of meetings) {
    if (!isAllowedSlotTimePair(meeting.startTime, meeting.endTime)) {
      this.invalidate("meetings", "Each meeting must use one of the approved timetable slots.");
      break;
    }
    const key = `${meeting.day}-${meeting.startTime}`;
    if (seen.has(key)) {
      this.invalidate("meetings", "Two meetings cannot use the same day and slot.");
      break;
    }
    seen.add(key);
  }
  if (this.assignedStudent && this.publicationStatus !== "PUBLISHED") {
    this.invalidate("publicationStatus", "An offering with an assigned student must stay published.");
  }
});

bachelorOfferingSchema.index({ bachelorProject: 1, academicTerm: 1 }, { unique: true });
bachelorOfferingSchema.index({ academicTerm: 1, publicationStatus: 1 });

bachelorOfferingSchema.statics.DAYS = DAYS;
bachelorOfferingSchema.statics.MAX_MEETINGS_PER_WEEK = MAX_MEETINGS_PER_WEEK;

module.exports = mongoose.model("BachelorOffering", bachelorOfferingSchema);
