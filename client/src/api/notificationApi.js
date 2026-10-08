import api from "./axios";

export const getMyNotifications = () => {
  return api.get("/api/notifications");
};

export const markNotificationAsRead = (notificationId) => {
  return api.patch(`/api/notifications/${notificationId}/read`);
};