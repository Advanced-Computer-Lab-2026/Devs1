const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const {
  getMyNotificationsController,
  markNotificationAsReadController,
  markAllNotificationsAsReadController,
} = require("../controllers/notificationController");
const { validateNotificationParams } = require("../validators/notificationValidator");

const router = express.Router();

router.use(authMiddleware);
router.get("/", getMyNotificationsController);
router.patch("/read-all", markAllNotificationsAsReadController);
router.post("/read-all", markAllNotificationsAsReadController);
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
