const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    fullName: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      validate: {
        validator: function (value) {
          if (!this.role) return true;

          const isStudent = this.role === "STUDENT";
          const isStudentEmail = value.endsWith("@student.guc.edu.eg");
          const isStaffEmail = value.endsWith("@guc.edu.eg");

          return isStudent ? isStudentEmail : isStaffEmail;
        },
        message: "Email domain does not match the user's role.",
      },
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    role: {
      type: String,
      enum: ["STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"],
      required: true,
    },

    accountStatus: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      required: true,
      default: "ACTIVE",
    },

    passwordChangedAt: {
      type: Date,
    },

    passwordReset: {
      otpHash: {
        type: String,
      },
      expiresAt: {
        type: Date,
      },
      usedAt: {
        type: Date,
      },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("User", userSchema);