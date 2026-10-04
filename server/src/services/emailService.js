const nodemailer = require("nodemailer");

const sendPasswordResetOTP = async (email, otp) => {
  if ((process.env.EMAIL_MODE || "console").toLowerCase() === "console") {
    console.log(`Password reset OTP for ${email}: ${otp}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: email,
    subject: "GUC Password Reset OTP",
    text: `Your password reset OTP is: ${otp}. It expires in 10 minutes.`,
  });
};

// Requirement 13: email an Advisor when their advising-system membership changes.
const sendAdvisorMembershipNotification = async (email, action) => {
  const wasAdded = action === "add";
  const membershipChange = wasAdded ? "added to" : "removed from";
  const subject = wasAdded
    ? "GUC Advising System Membership Added"
    : "GUC Advising System Membership Removed";
  const text = `Your advisor membership has been ${membershipChange} the GUC advising system.`;

  if ((process.env.EMAIL_MODE || "console").toLowerCase() === "console") {
    console.log(`Advisor membership notification for ${email}: ${text}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: email,
    subject,
    text,
  });
};

module.exports = {
  sendPasswordResetOTP,
  sendAdvisorMembershipNotification,
};
