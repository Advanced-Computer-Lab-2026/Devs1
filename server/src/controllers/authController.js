const jwt = require("jsonwebtoken");
const {
  loginUser,
  requestPasswordReset,
  resetPassword,
} = require("../services/authService");

const login = async (req, res) => {
  try {
    const { probationWarning, ...user } = await loginUser(req.body.email, req.body.password);
    const token = jwt.sign(
      { id: user.id.toString(), role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.status(200).json({
      message: "Login successful.",
      token,
      user,
      ...(probationWarning ? { probationWarning } : {}),
    });
  } catch (error) {
    const statusCode =
      error.message === "Account is inactive." ? 403 : 401;

    res.status(statusCode).json({
      message: error.message,
    });
  }
};

const forgotPassword = async (req, res) => {
  try {
    await requestPasswordReset(req.body.email);
    res.status(200).json({ message: "Password reset OTP sent." });
  } catch (error) {
    res.status(error.message === "Email address not found." ? 404 : 500).json({
      message: error.message,
    });
  }
};

const resetPasswordController = async (req, res) => {
  try {
    await resetPassword(req.body.email, req.body.otp, req.body.newPassword);
    res.status(200).json({ message: "Password reset successful." });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const logout = (req, res) => {
  res.status(200).json({ message: "Logout successful." });
};

module.exports = {
  login,
  forgotPassword,
  resetPassword: resetPasswordController,
  logout,
};
