import ContentSkeleton, { SkeletonCourseItems, SkeletonLine } from "../components/ContentSkeleton";
import ProfileLabel from "../components/ProfileLabel";
import LogoutLabel from "../components/LogoutLabel";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/axios";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { statusLabel } from "./courseOfferingConstants";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";

export default function StandardStudentHomePage({ user, onLogout, loggingOut }) {
  const [schedule, setSchedule] = useState(null);
  const [notifications, setNotifications] = useState(null);
  const [scheduleError, setScheduleError] = useState("");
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
    getStudentSchedule()
      .then(({ data }) => { if (active) setSchedule(data); })
      .catch((error) => {
        if (active) setScheduleError(getApiErrorMessage(error, "Unable to load your schedule."));
      });
    api.get("/api/notifications")
      .then(({ data }) => { if (active) setNotifications(data.notifications || []); })
      .catch(() => { if (active) setNotificationsError("Unable to load notifications."); });
    return () => { active = false; };
  }, []);

  const names = user.fullName.trim().split(/\s+/);
  const initials = names.slice(0, 2).map((name) => name[0]).join("").toUpperCase();
  const hasProcessedSchedule = schedule?.status === "PROCESSED" && schedule.type === "STANDARD";

  return (
    <main className="student-home-page standard-student-dashboard">
      <div className="student-home-shell standard-student-board">
        <section className="student-home-panel standard-student-week" aria-labelledby="standard-student-schedule-heading">
          <header className="standard-student-panel-header">
            <div className="standard-student-greeting-notch">
              <h1 id="standard-student-greeting">
                <span>Welcome back, <strong>{names[0]}</strong></span>
              </h1>
            </div>
            {!schedule && !scheduleError && <ul className="standard-student-schedule-tags" aria-label="Loading schedule details">
              {[60, 90, 80].map(width => <li key={width}><SkeletonLine width={`${width}px`} className="skeleton-tag" /></li>)}
            </ul>}
            {schedule && (
              <ul className="standard-student-schedule-tags" aria-label="Schedule details">
                <li>Credits: {schedule.registeredCreditHours}</li>
                {schedule.scheduleId && <li>Status: {statusLabel(schedule.status.replaceAll("_", " "))}</li>}
                {schedule.type && <li>Type: {statusLabel(schedule.type)}</li>}
              </ul>
            )}
          </header>
          <h2 className="standard-student-schedule-heading" id="standard-student-schedule-heading">Schedule</h2>
          {!schedule && (scheduleError ? <p className="student-home-message" role="alert">{scheduleError}</p> : <ContentSkeleton variant="timetable" label="Loading your schedule..." />)}
          {schedule && !schedule.weeklyActivities.length && (
            <p className="student-home-message">{schedule.message || "No classes are scheduled."}</p>
          )}
          {(schedule || scheduleError) && <StudentWeeklyTimetable
            activities={schedule?.weeklyActivities ?? []}
            daysOff={schedule?.scheduleId ? schedule.daysOff : undefined}
            showEndTimes
          />}
          <section className="standard-student-courses" aria-labelledby="standard-student-courses-heading">
            <h2 id="standard-student-courses-heading">Registered courses</h2>
            {!schedule && !scheduleError ? <SkeletonCourseItems /> : schedule?.courses.length > 0 ? (
              <ul className="standard-student-course-list">
                {schedule.courses.map((course) => (
                  <li key={course.courseId}>
                    <strong>{course.code}</strong>
                    <span>{course.name}</span>
                    <small>{course.creditHours} credits</small>
                  </li>
                ))}
              </ul>
            ) : schedule && <p className="student-home-message">No registered courses for this schedule.</p>}
          </section>
          <footer className="standard-student-schedule-summary">
            <Link to="/my/schedule">View schedule <span aria-hidden="true">→</span></Link>
          </footer>
        </section>

        <aside className="standard-student-sidebar" aria-label="Notifications and schedule options">
          <section className="student-home-panel standard-student-notices" aria-labelledby="standard-student-notifications">
            <header className="standard-student-panel-header">
              <h2 id="standard-student-notifications">Notifications</h2>
              <div className="standard-student-profile-notch">
                <details className="student-home-profile">
                  <summary aria-label="Open profile menu">{initials}</summary>
                  <div className="student-home-profile-menu">
                    <Link to="/my/profile"><ProfileLabel /></Link>
                    <button type="button" onClick={onLogout} disabled={loggingOut}><LogoutLabel loading={loggingOut} /></button>
                  </div>
                </details>
              </div>
            </header>
            {!notifications && (notificationsError ? <p className="student-home-message" role="alert">{notificationsError}</p> : <ContentSkeleton variant="notifications" cards={3} label="Loading notifications..." />)}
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

          <section className="student-home-panel standard-student-options" aria-labelledby="standard-student-options-heading">
            <h2 id="standard-student-options-heading">Schedule options</h2>
            <ul className="student-home-actions">
              <li>{hasProcessedSchedule ? (
                <Link to="/schedule/swap-groups">Submit swap request <span aria-hidden="true">→</span></Link>
              ) : <span className="standard-student-unavailable">Submit swap request</span>}</li>
              <li><Link to="/schedule/swap-requests">View my swap requests <span aria-hidden="true">→</span></Link></li>
              <li><Link to="/my/academic-history">Academic history <span aria-hidden="true">→</span></Link></li>
            </ul>
            {schedule && !hasProcessedSchedule && <p className="student-home-message">Swap requests open once your standard schedule is processed.</p>}
          </section>
        </aside>
      </div>
    </main>
  );
}
