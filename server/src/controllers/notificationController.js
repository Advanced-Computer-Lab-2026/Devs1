const {
  getMyNotifications,
  markNotificationAsRead,
} = require("../services/notificationService");

const getMyNotificationsController = async (req, res) => {
  try {
    const notifications = await getMyNotifications(req.user.id);
    return res.status(200).json({ notifications });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load notifications:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load notifications.",
    });
  }
};

const markNotificationAsReadController = async (req, res) => {
  try {
    const notification = await markNotificationAsRead(
      req.user.id,
      req.params.notificationId
    );
    return res.status(200).json({ notification });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to mark notification as read:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to update notification.",
    });
  }
};

module.exports = {
  getMyNotificationsController,
  markNotificationAsReadController,
};
