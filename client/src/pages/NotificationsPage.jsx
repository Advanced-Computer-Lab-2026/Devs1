import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import api from "../api/axios";
import AppPageShell from "./AppPageShell";
import { useAuth } from "../context/useAuth";

const formatDate = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

export default function NotificationsPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [markingId, setMarkingId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const key = `notifications:last-opened:${user?.id || user?._id || user?.email}`;
    localStorage.setItem(key, String(Date.now()));

    api
      .get("/api/notifications")
      .then(({ data }) => {
        if (!cancelled) setNotifications(data.notifications);
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(
            getApiErrorMessage(error, "Unable to load your notifications.")
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleMarkAsRead = async (notificationId) => {
    setMarkingId(notificationId);
    setMessage("");

    try {
      await api.patch(
        `/api/notifications/${encodeURIComponent(notificationId)}/read`
      );

      setNotifications((current) =>
        current.map((notification) =>
          notification._id === notificationId
            ? { ...notification, isRead: true }
            : notification
        )
      );
    } catch (error) {
      setMessage(
        getApiErrorMessage(error, "Unable to mark the notification as read.")
      );
    } finally {
      setMarkingId(null);
    }
  };

  const unreadCount = notifications.filter(
    (notification) => !notification.isRead
  ).length;

  return (
    <AppPageShell
      eyebrow="ACCOUNT"
      title="Notifications."
      description={`${unreadCount} unread notification${
        unreadCount === 1 ? "" : "s"
      }.`}
      backTo="/home"
      backLabel="Home"
    >
      {message ? (
        <p className="feedback feedback-error" role="alert">
          {message}
        </p>
      ) : null}

      {loading ? (
        <p className="admin-hint loading-indicator">
          Loading notifications...
        </p>
      ) : null}

      {!loading && notifications.length === 0 ? (
        <p className="admin-hint">You have no notifications.</p>
      ) : null}

      {!loading && notifications.length > 0 ? (
        <section aria-label="Your notifications">
          {notifications.map((notification) => (
            <article
              className="admin-panel"
              key={notification._id}
              aria-label={
                notification.isRead ? "Read notification" : "Unread notification"
              }
            >
              <div className="panel-header">
                <h2 className="panel-title">{notification.title}</h2>
                <span>{notification.isRead ? "Read" : "Unread"}</span>
              </div>

              <p>{notification.message}</p>
              <p className="admin-hint">
                {notification.type} · {formatDate(notification.createdAt)}
              </p>

              {!notification.isRead ? (
                <button
                  className="primary-button action-button"
                  type="button"
                  onClick={() => handleMarkAsRead(notification._id)}
                  disabled={markingId === notification._id}
                >
                  {markingId === notification._id
                    ? "Marking..."
                    : "Mark as read"}
                </button>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
    </AppPageShell>
  );
}
