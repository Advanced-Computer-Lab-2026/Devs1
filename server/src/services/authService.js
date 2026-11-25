const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Student = require("../models/Student");
const { sendPasswordResetOTP } = require("./emailService");
const { sendLoginProbationWarning } = require("./probationWarningService");

const OTP_VALIDITY_MS = 10 * 60 * 1000;

const normalizeEmail = (email) => email.trim().toLowerCase();

const loginUser = async (email, password) => {
  const normalizedEmail = normalizeEmail(email);

  const user = await User.findOne({ email: normalizedEmail }).select(
    "+passwordHash"
  );

  if (!user) {
    throw new Error("Email address not found.");
  }

  if (user.accountStatus !== "ACTIVE") {
    throw new Error("Account is inactive.");
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);

  if (!passwordMatches) {
    throw new Error("Incorrect password.");
  }

  let studentType;
  if (user.role === "STUDENT") {
    const student = await Student.findOne({ user: user._id }).select("studentType");
    studentType = student?.studentType;
  }

  let probationWarning;
  if (studentType === "ADVISING") {
    try {
      const result = await sendLoginProbationWarning(user._id);
      probationWarning = result.notification;
    } catch {
      console.error("Unable to prepare the login probation warning email.");
    }
  }

  return {
    id: user._id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    ...(studentType ? { studentType } : {}),
    ...(probationWarning ? { probationWarning } : {}),
  };
};

const requestPasswordReset = async (email) => {
  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+passwordReset.otpHash"
  );

  if (!user) {
    throw new Error("Email address not found.");
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  user.passwordReset = {
    otpHash: await bcrypt.hash(otp, 10),
    expiresAt: new Date(Date.now() + OTP_VALIDITY_MS),
    usedAt: null,
  };
  await user.save();
  await sendPasswordResetOTP(user.email, otp);
};

const resetPassword = async (email, otp, newPassword) => {
  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+passwordHash +passwordReset.otpHash"
  );

  if (!user || !user.passwordReset?.otpHash) {
    throw new Error("Password reset OTP is invalid or missing.");
  }

  if (user.passwordReset.usedAt) {
    throw new Error("Password reset OTP has already been used.");
  }

  if (!user.passwordReset.expiresAt || user.passwordReset.expiresAt < new Date()) {
    throw new Error("Password reset OTP has expired.");
  }

  if (!(await bcrypt.compare(otp, user.passwordReset.otpHash))) {
    throw new Error("Password reset OTP is incorrect.");
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.passwordChangedAt = new Date();
  user.passwordReset.usedAt = new Date();
  user.passwordReset.otpHash = undefined;
  await user.save();
};

module.exports = {
  loginUser,
  requestPasswordReset,
  resetPassword,
};
