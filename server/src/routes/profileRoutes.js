const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { getMyProfileController } = require("../controllers/profileController");
const router = express.Router();

router.use(authMiddleware);
router.get("/me", getMyProfileController);

module.exports = router;