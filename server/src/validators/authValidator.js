const validateLogin = (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      message: "Email and password are required.",
    });
  }

  next();
};

const validateForgotPassword = (req, res, next) => {
  if (!req.body.email) {
    return res.status(400).json({ message: "Email is required." });
  }
  next();
};

const validateResetPassword = (req, res, next) => {
  const { email, otp, newPassword } = req.body;
  if (!email || !otp || !newPassword) {
    return res.status(400).json({
      message: "Email, OTP, and new password are required.",
    });
  }
  if (!/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: "OTP must be 6 digits." });
  }
  next();
};

module.exports = {
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
};