const mongoose = require("mongoose");
const Notification = require("../models/Notification");

const getMyNotifications = async (userId) => {
  return Notification.find({
    recipient: userId,
    channels: "IN_APP",
  }).sort({ createdAt: -1 });
};
const markNotificationAsRead = async (userId, notificationId) => {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    const error = new Error("Invalid notification ID.");
    error.statusCode = 400;
    throw error;
  }
  const notification = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      recipient: userId,
      channels: "IN_APP",
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    },
    {
      returnDocument: "after",
    }
  );

  if (!notification) {
    const error = new Error("Notification not found.");
    error.statusCode = 404;
    throw error;
  }

  return notification;
};

module.exports = {
  getMyNotifications,
  markNotificationAsRead,
};