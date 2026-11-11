import { useEffect, useRef, useState } from "react";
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
  const userKey = user?.id || user?._id || user?.email || "";
  return <NotificationList key={userKey} userKey={userKey} />;
}

function NotificationList({ userKey }) {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [markingIds, setMarkingIds] = useState(new Set());
  const [rowErrors, setRowErrors] = useState({});
  const [actionMessage, setActionMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(new Set());

  useEffect(() => {
    let cancelled = false;
    const invalidResponse = new Error("Invalid notification response.");
    api
      .get("/api/notifications")
      .then(({ data }) => {
        if (cancelled) return;
        if (!Array.isArray(data?.notifications) || data.notifications.some((notification) =>
          !notification || typeof notification._id !== "string" || !notification._id ||
          typeof notification.title !== "string" || typeof notification.message !== "string" ||
          typeof notification.isRead !== "boolean")) {
          throw invalidResponse;
        }
        setNotifications(data.notifications);
        setMessage("");
        // A failed visit must not acknowledge notifications the user never saw.
        const viewedAt = Date.now();
        try { localStorage.setItem(`notifications:last-opened:${userKey}`, String(viewedAt)); }
        catch { /* Reading notifications remains usable when storage is unavailable. */ }
        window.dispatchEvent(new CustomEvent("guc:notifications-seen", { detail: { userKey, viewedAt } }));
      })
      .catch((error) => {
        if (!cancelled) {
          setNotifications([]);
          const fallback = "Unable to load your notifications. Please try again.";
          const text = error === invalidResponse ? fallback : getApiErrorMessage(error, fallback);
          setMessage(typeof text === "string" ? text : fallback);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempt, userKey]);

  const handleMarkAsRead = async (notificationId) => {
    if (pending.current.has(notificationId) || !notifications.some((notification) => notification._id === notificationId && !notification.isRead)) return;
    pending.current.add(notificationId);
    setMarkingIds((current) => new Set(current).add(notificationId));
    setRowErrors((current) => { const next = { ...current }; delete next[notificationId]; return next; });
    setActionMessage("");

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
      setActionMessage(`Marked "${notifications.find((notification) => notification._id === notificationId)?.title || "Notification"}" as read.`);
    } catch (error) {
      const fallback = "Unable to mark the notification as read. Try again.";
      const text = getApiErrorMessage(error, fallback);
      setRowErrors((current) => ({ ...current, [notificationId]: typeof text === "string" ? text : fallback }));
    } finally {
      pending.current.delete(notificationId);
      setMarkingIds((current) => { const next = new Set(current); next.delete(notificationId); return next; });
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

      {actionMessage ? <p className="feedback feedback-success" role="status">{actionMessage}</p> : null}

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
              aria-busy={markingIds.has(notification._id)}
              aria-label={
                notification.isRead ? "Read notification" : "Unread notification"
              }
            >
              <td><span className="cell-primary">{notification.title}</span>
                <span className="cell-secondary">{notification.isRead ? "Read" : "Unread"}</span>
                <details className="request-row-details"><summary aria-label={`Details for ${notification.title}`}>Details</summary><p>{notification.message}</p></details>
              </td>
              <td className="cell-nowrap">{formatDate(notification.createdAt)}</td>
              <td>
              {!notification.isRead ? (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => handleMarkAsRead(notification._id)}
                  disabled={markingIds.has(notification._id)}
                  aria-describedby={rowErrors[notification._id] ? `notification-error-${notification._id}` : undefined}
                >
                  {markingIds.has(notification._id)
                    ? "Marking..."
                    : "Mark as read"}
                </button>
              ) : null}
              {rowErrors[notification._id] ? <p id={`notification-error-${notification._id}`} className="feedback feedback-error" role="alert">{rowErrors[notification._id]}</p> : null}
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
