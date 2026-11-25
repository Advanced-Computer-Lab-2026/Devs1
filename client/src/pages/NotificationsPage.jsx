import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import api from "../api/axios";
import { operationToast } from "../utils/operationToast";
import AppPageShell from "./AppPageShell";
import { useAuth } from "../context/useAuth";
import "./notifications.css";

const formatDate = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short", hour12: true,
  }).format(date);
};

export default function NotificationsPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [markingId, setMarkingId] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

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
          setLoadFailed(true);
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
  }, [user, retryCount]);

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
      operationToast.success({ key: `notification-read:${notificationId}`, title: "Notification marked as read", description: "It is no longer counted as unread." });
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
      eyebrow="Account activity"
      title="Notifications"
      description={`${unreadCount} unread · ${notifications.length} total`}
      backTo="/home"
      backLabel="Home"
    >
      <div className="notifications-page">
        {message ? (
          <p className="feedback feedback-error" role="alert">
            {message}
          </p>
        ) : null}

        {loadFailed ? (
          <button className="notification-read-action notifications-retry" type="button"
            onClick={() => {
              setLoading(true);
              setLoadFailed(false);
              setMessage("");
              setRetryCount((count) => count + 1);
            }}>
            Try again
          </button>
        ) : null}

        {loading ? (
          <ContentSkeleton variant="notifications" cards={4} refreshing={notifications.length > 0} label="Loading notifications..." />
        ) : null}

        {!loading && !loadFailed && notifications.length === 0 ? (
          <p className="admin-hint notifications-state">You have no notifications yet.</p>
        ) : null}

        {!loading && !loadFailed && notifications.length > 0 ? (
          <section className="notifications-list" aria-label="Your notifications">
            {notifications.map((notification) => (
              <article
                className={`notification-card${notification.isRead ? " is-read" : " is-unread"}`}
                key={notification._id}
                aria-label={notification.isRead ? "Read notification" : "Unread notification"}
              >
                <div className="notification-marker" aria-hidden="true" />
                <div className="notification-content">
                  <div className="notification-heading">
                    <h2>{notification.title}</h2>
                    <time dateTime={notification.createdAt}>{formatDate(notification.createdAt)}</time>
                  </div>
                  <p>{notification.message}</p>
                </div>
                {!notification.isRead ? (
                  <button
                    className="notification-read-action"
                    type="button"
                    onClick={() => handleMarkAsRead(notification._id)}
                    disabled={markingId === notification._id}
                  >
                    {markingId === notification._id ? "Marking..." : "Mark as read"}
                  </button>
                ) : null}
              </article>
            ))}
          </section>
        ) : null}
      </div>
    </AppPageShell>
  );
}
