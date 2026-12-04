import ContentSkeleton, { SkeletonCourseItems, SkeletonLine } from "../components/ContentSkeleton";
import ProfileLabel from "../components/ProfileLabel";
import LogoutLabel from "../components/LogoutLabel";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/axios";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { getMyEvents } from "../api/eventApi";
import { statusLabel } from "./courseOfferingConstants";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import DashboardUpcomingEvents from "../components/DashboardUpcomingEvents";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";

export default function StandardStudentHomePage({ user, onLogout, loggingOut }) {
  const showIsland = useAdvisorNavigation()?.enabled;
  const [schedule, setSchedule] = useState(null);
  const [notifications, setNotifications] = useState(null);
  const [events, setEvents] = useState(null);
  const [calendarStatus, setCalendarStatus] = useState("DISCONNECTED");
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState("");
  const [scheduleError, setScheduleError] = useState("");
  const [notificationsError, setNotificationsError] = useState("");
  const notificationPreview = useRef(null);
  const [previewClipped, setPreviewClipped] = useState(false);

  const loadUpcomingEvents = useCallback(async () => {
    try {
      const { data } = await getMyEvents({ upcoming: true });
      setEvents(Array.isArray(data?.events) ? data.events : []);
      setCalendarStatus(data?.calendarStatus || "DISCONNECTED");
      setEventsError("");
    } catch {
      setEvents([]);
      setEventsError("Unable to load upcoming events.");
    } finally {
      setEventsLoading(false);
    }
  }, []);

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
    getMyEvents({ upcoming: true })
      .then(({ data }) => {
        if (!active) return;
        setEvents(Array.isArray(data?.events) ? data.events : []);
        setCalendarStatus(data?.calendarStatus || "DISCONNECTED");
        setEventsError("");
      })
      .catch(() => {
        if (active) {
          setEvents([]);
          setEventsError("Unable to load upcoming events.");
        }
      })
      .finally(() => {
        if (active) setEventsLoading(false);
      });
    return () => { active = false; };
  }, []);

  const names = user.fullName.trim().split(/\s+/);
  const initials = names.slice(0, 2).map((name) => name[0]).join("").toUpperCase();

  return (
    <main className={`student-home-page standard-student-dashboard${showIsland ? " advisor-island-page normal-student-island-page" : ""}`}>
      <div className="student-home-shell standard-student-board">
        <section className="student-home-panel standard-student-week" aria-labelledby="standard-student-schedule-heading">
          {showIsland && <h1 className="visually-hidden">Home</h1>}
          <header className={`standard-student-panel-header${showIsland ? " normal-student-home-header" : ""}`}>
            {showIsland ? <NormalStudentNavigationRow /> : <div className="standard-student-greeting-notch">
              <h1 id="standard-student-greeting">
                <span>Welcome back, <strong>{names[0]}</strong></span>
              </h1>
            </div>}
            <div className={showIsland ? "normal-student-header-details" : "standard-student-home-content"}>
            {showIsland && <h2 className="standard-student-schedule-heading" id="standard-student-schedule-heading">Schedule</h2>}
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
            </div>
          </header>
          <div className={showIsland ? "normal-student-home-body" : "standard-student-home-content"}>
          {!showIsland && <h2 className="standard-student-schedule-heading" id="standard-student-schedule-heading">Schedule</h2>}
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
          <DashboardUpcomingEvents
            events={events}
            loading={eventsLoading}
            error={eventsError}
            calendarStatus={calendarStatus}
            courses={schedule?.courses ?? []}
            onEventsChanged={loadUpcomingEvents}
          />
          <footer className="standard-student-schedule-summary">
            <Link to="/my/schedule">View schedule <span aria-hidden="true">→</span></Link>
          </footer>
          </div>
        </section>

        <aside className="standard-student-sidebar" aria-label="Notifications">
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
            {!notifications && (notificationsError ? <p className="student-home-message" role="alert">{notificationsError}</p> : <ContentSkeleton variant="notifications" cards={6} label="Loading notifications..." />)}
            {notifications?.length === 0 && <p className="student-home-message">You have no notifications.</p>}
            {notifications?.length > 0 && (
              <div className="standard-student-notification-overview">
                <div
                  ref={notificationPreview}
                  className={`standard-student-notification-preview${previewClipped ? " has-more" : ""}`}
                >
                  <ul className="student-home-notification-list">
                    {notifications.map(({ _id, title, message, isRead }) => (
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
              <Link className="student-home-all-notifications" to="/notifications">
                <span>All notifications</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
