const mongoose = require("mongoose");
const { isValidPreferenceValue } = require("../utils/schedulingPreferenceValue");

const schedulingPreferenceSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    academicTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicTerm",
      required: true,
    },

    preferences: {
      type: [
        new mongoose.Schema(
          {
            type: {
              type: String,
              enum: [
                "PREFERRED_DAY",
                "AVOIDED_DAY",
                "PREFERRED_TIME_RANGE",
                "AVOIDED_TIME_RANGE",
                "PREFERRED_GROUP",
                "DESIRED_DAY_OFF",
              ],
              required: true,
            },
            value: {
              type: mongoose.Schema.Types.Mixed,
              required: true,
              validate: {
                validator(value) { return isValidPreferenceValue(this.type, value); },
                message: "Preference value must match its type.",
              },
            },
            priority: { type: Number, required: true, min: 1, max: 100 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },

    note: {
      type: String,
      trim: true,
      maxlength: 2000,
    },

    lastSubmittedAt: { type: Date },
    lastUpdatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

schedulingPreferenceSchema.index(
  { student: 1, academicTerm: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  "SchedulingPreference",
  schedulingPreferenceSchema
);
