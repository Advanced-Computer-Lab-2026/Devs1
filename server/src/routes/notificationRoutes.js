const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const {
  getMyNotificationsController,
  markNotificationAsReadController,
} = require("../controllers/notificationController");
const { validateNotificationParams } = require("../validators/notificationValidator");

const router = express.Router();

router.use(authMiddleware);
router.get("/", getMyNotificationsController);
router.patch(
  "/:notificationId/read",
  validateNotificationParams,
  markNotificationAsReadController
);
router.post(
  "/:notificationId/read",
  validateNotificationParams,
  markNotificationAsReadController
);

module.exports = router;
