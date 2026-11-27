const nodemailer = require("nodemailer");

const sendPasswordResetOTP = async (email, otp) => {
  // Always log the OTP as a development/testing fallback.
  console.log(`Password reset OTP for ${email}: ${otp}`);

  if ((process.env.EMAIL_MODE || "console").toLowerCase() === "console") return;

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD,
    },
  });

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject: "Password Reset OTP",
      text: `Your password reset OTP is: ${otp}. It expires in 10 minutes.`,
    });
  } catch (error) {
    console.error(`Could not send OTP email to ${email}; use the console OTP above.`, error.message);
  }
};

// Requirement 13: email an Advisor when their advising-system membership changes.
const sendAdvisorMembershipNotification = async (email, action) => {
  const wasAdded = action === "add";
  const membershipChange = wasAdded ? "added to" : "removed from";

  const subject = wasAdded
    ? "GUC Advising System Membership Added"
    : "GUC Advising System Membership Removed";

  const text = `Your advisor membership has been ${membershipChange} the GUC advising system.`;

  // Always log to console as a fallback
  console.log(
    `Advisor membership notification for ${email}: ${text}`
  );

  if ((process.env.EMAIL_MODE || "console").toLowerCase() === "console") {
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD,
    },
  });
  
  try {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject,
      text,
    });
  } catch (error) {
    console.error(
      `Could not send membership notification to ${email}; use the console notification above.`,
      error.message
    );
  }
};

// Requirement 118: the caller persists and retries a warning before invoking
// this function, so transport errors must propagate to the outbox worker.
const sendProbationWarningEmail = async (email, text) => {
  const subject = "GUC Academic Probation Warning";
  if ((process.env.EMAIL_MODE || "console").toLowerCase() === "console") {
    throw new Error("Probation warning email delivery is disabled in console mode.");
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD,
    },
  });

  await transporter.sendMail({ from: process.env.EMAIL_USER, to: email, subject, text });
};

module.exports = {
  sendPasswordResetOTP,
  sendAdvisorMembershipNotification,
  sendProbationWarningEmail,
};
