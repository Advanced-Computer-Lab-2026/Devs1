const mongoose = require("mongoose");

// Requirement 60: the bachelor catalogue managed by Administrators. Each term
// a project is offered through a BachelorOffering with weekly supervisor
// meetings. Projects are loaded from server/data/bachelorProjects.js by
// seedBachelorProjects.js or edited on the Bachelor catalogue page.
const bachelorProjectSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      match: /^BP-\d{3}$/,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 200,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 5000,
    },

    // The doctor supervising the project and holding its meetings.
    supervisor: {
      fullName: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
      email: {
        type: String,
        trim: true,
        lowercase: true,
        match: /^[^\s@]+@guc\.edu\.eg$/,
      },
    },

    // Required major: CS (CSEN) or DMET.
    majors: {
      type: [{ type: String, enum: ["CS", "DMET"] }],
      validate: {
        validator: (majors) => majors.length > 0 && new Set(majors).size === majors.length,
        message: "A bachelor project must list at least one major, each only once.",
      },
    },
  },
  {
    timestamps: true,
  }
);

bachelorProjectSchema.index({ majors: 1, code: 1 });

module.exports = mongoose.model("BachelorProject", bachelorProjectSchema);
