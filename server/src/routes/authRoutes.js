const express = require("express");
const {
	login,
	forgotPassword,
	resetPassword,
	logout,
} = require("../controllers/authController");
const {
	validateLogin,
	validateForgotPassword,
	validateResetPassword,
} = require("../validators/authValidator");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/login", validateLogin, login);
router.post("/forgot-password", validateForgotPassword, forgotPassword);
router.post("/reset-password", validateResetPassword, resetPassword);
router.post("/logout", authMiddleware, logout);

module.exports = router;