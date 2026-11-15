import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getMyNotifications } from "../api/notificationApi";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";

export default function DashboardNotifications({ initials, onLogout, loggingOut }) {
  const headingId = useId();
  const [notifications, setNotifications] = useState(null);
  const [notificationsError, setNotificationsError] = useState("");

  const notificationPreview = useRef(null);
  const [previewClipped, setPreviewClipped] = useState(false);

  useEffect(() => {
    const preview = notificationPreview.current;
    if (!preview) return;

    const list = preview.firstElementChild;
    const observer = new ResizeObserver(() => {
      setPreviewClipped(preview.scrollHeight > preview.clientHeight);
    });
    observer.observe(preview);
    observer.observe(list);
    return () => observer.disconnect();
  }, [notifications]);

  useEffect(() => {
    let active = true;
    getMyNotifications()
      .then(({ data }) => { if (active) setNotifications(data.notifications || []); })
      .catch(() => { if (active) setNotificationsError("Unable to load notifications."); });
    return () => { active = false; };
  }, []);

  return (
    <section className="student-home-panel standard-student-notices admin-dashboard-notices" aria-labelledby={headingId}>
      <header className="standard-student-panel-header">
        <h2 id={headingId}>Notifications</h2>
        <div className="standard-student-profile-notch">
          <details className="student-home-profile">
            <summary aria-label="Open profile menu">{initials}</summary>
            <div className="student-home-profile-menu">
              <Link to="/my/profile">My profile</Link>
              <button type="button" onClick={onLogout} disabled={loggingOut}>{loggingOut ? "Logging out…" : "Log out"}</button>
            </div>
          </details>
        </div>
      </header>
      {!notifications && <p className="student-home-message" role="status">{notificationsError || "Loading notifications…"}</p>}
      {notifications?.length === 0 && <p className="student-home-message">You have no notifications.</p>}
      {notifications?.length > 0 && (
        <div className="standard-student-notification-overview">
          <div
            ref={notificationPreview}
            className={`standard-student-notification-preview${previewClipped ? " has-more" : ""}`}
          >
            <ul className="student-home-notification-list">
              {notifications.slice(0, 3).map(({ _id, title, message, isRead }) => (
                <li key={_id}>
                  <strong>{title}{!isRead && <span className="student-home-notification-tag">Unread</span>}</strong>
                  <p>{message}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="student-home-notifications-footer">
        {notifications?.[3] && (
          <div className="standard-student-footer-preview">
            <strong>{notifications[3].title}</strong>
            <p>{notifications[3].message}</p>
          </div>
        )}
        <Link className="student-home-all-notifications" to="/notifications">
          <span>All notifications</span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}
