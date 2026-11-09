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
  const [attempt, setAttempt] = useState(0);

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
  }, [attempt, user?.id, user?._id, user?.email]);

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
      title="Notifications"
      description={`${unreadCount} unread notification${
        unreadCount === 1 ? "" : "s"
      }.`}
      backTo="/home"
      backLabel="Home"
    >
      {message ? (
        <div className="feedback feedback-error" role="alert"><p>{message}</p>
          <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
        </div>
      ) : null}

      {loading ? (
        <p className="admin-hint loading-indicator" role="status">
          Loading notifications...
        </p>
      ) : null}

      {!loading && !message && notifications.length === 0 ? (
        <p className="admin-hint">You have no notifications.</p>
      ) : null}

      {!loading && notifications.length > 0 ? (
        <section className="admin-panel" aria-label="Your notifications">
          <div className="coordinator-table-scroll"><table className="group-table advising-table">
            <thead><tr><th scope="col">Notification</th><th scope="col">Received</th><th scope="col">Action</th></tr></thead>
            <tbody>
          {notifications.map((notification) => (
            <tr
              key={notification._id}
              aria-label={
                notification.isRead ? "Read notification" : "Unread notification"
              }
            >
              <td><span className="cell-primary">{notification.title}</span>
                <span className="cell-secondary">{notification.isRead ? "Read" : "Unread"}</span>
                <details className="request-row-details"><summary>Details</summary><p>{notification.message}</p></details>
              </td>
              <td className="cell-nowrap">{formatDate(notification.createdAt)}</td>
              <td>
              {!notification.isRead ? (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => handleMarkAsRead(notification._id)}
                  disabled={markingId === notification._id}
                >
                  {markingId === notification._id
                    ? "Marking..."
                    : "Mark as read"}
                </button>
              ) : null}
              </td>
            </tr>
          ))}
            </tbody>
          </table></div>
        </section>
      ) : null}
    </AppPageShell>
  );
}
