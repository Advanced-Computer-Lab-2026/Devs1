const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const {
  getMyNotificationsController,
  markNotificationAsReadController,
} = require("../controllers/notificationController");

const router = express.Router();

router.use(authMiddleware);
router.get("/", getMyNotificationsController);
router.patch("/:notificationId/read", markNotificationAsReadController);

module.exports = router;
