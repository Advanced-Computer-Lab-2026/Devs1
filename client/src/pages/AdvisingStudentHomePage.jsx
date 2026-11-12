import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/axios";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { termLabel } from "./advisingFormat";
import { DAYS, SLOT_TIME_PAIRS, statusLabel } from "./courseOfferingConstants";
import "./advisingStudentHome.css";

const scheduleLinks = [
  ["My Schedule", "/my/schedule", "M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 4v4m8-4v4M4 11h16m-12 4h2m4 0h2"],
  ["Scheduling Preferences", "/my/scheduling-preferences", "M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4"],
  ["My Slot-Change Requests", "/my/slot-change-requests", "M4 8h16m-3-3 3 3-3 3M20 16H4m3-3-3 3 3 3"],
];
const academicLinks = [
  ["My Academic History", "/my/academic-history", "M7 4h7l5 5v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm7 0v5h5M9 12h6m-6 4h6"],
  ["Graduation Plan", "/my/graduation-plans", "m4 9 8-4 8 4-8 4-8-4Zm3 2v5c3 2 7 2 10 0v-5m3-2v6"],
  ["Exit-Exam Requests", "/my/exit-exam-requests", "M9 6H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2M9 4h6v4H9Zm0 10 2 2 4-4"],
];
const paymentLinks = [
  ["Extra-Hours Requests", "/my/extra-hours-requests", "M13 4a8 8 0 1 0 7 9M11 8v4l3 2m3-10v6m-3-3h6"],
  ["Payments & Deferred Charges", "/my/payment-history", "M6 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm-2 4h16m-12 4h3"],
  ["My Wallet", "/my/wallet", "M4 8l12-4v4M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8h2Zm14 4h-4a2 2 0 0 0 0 4h4"],
];
const notificationsPath = "/notifications";
const forwardArrow = "M5 12h14m-5-5 5 5-5 5";
const profilePath = "/my/profile";
const slotLabels = ["1st", "2nd", "3rd", "4th", "5th"];
const shortcuts = [
  ["Home", "/home", "m4 11 8-7 8 7v7a2 2 0 0 1-2 2h-3v-6H9v6H6a2 2 0 0 1-2-2Z"],
  ...scheduleLinks,
  ...academicLinks,
  ...paymentLinks,
];

function NavigationIcon({ path, className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function ActionPanel({ id, title, links, children }) {
  return (
    <section className={`student-home-panel student-home-${id}`} aria-labelledby={`student-home-${id}-heading`}>
      <h2 id={`student-home-${id}-heading`}>{title}</h2>
      <ul className="student-home-actions">
        {links.map(([label, path, icon]) => (
          <li key={path}>
            <Link to={path}>
              <NavigationIcon path={icon} />
              <span>{label}</span>
              <NavigationIcon path={forwardArrow} className="student-home-action-arrow" />
            </Link>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

function WeeklyTimetable({ activities }) {
  const cells = new Map();
  const otherActivities = [];
  for (const activity of activities) {
    const day = activity.dayName.toUpperCase();
    const slot = SLOT_TIME_PAIRS.findIndex(({ start }) => start === activity.startTime);
    if (slot === -1 || !DAYS.includes(day)) {
      otherActivities.push(activity);
      continue;
    }
    const cell = `${day}-${slot}`;
    if (!cells.has(cell)) cells.set(cell, []);
    cells.get(cell).push(activity);
  }

  return (
    <>
      <div className="student-home-table-scroll" tabIndex={0} role="region" aria-label="Weekly timetable">
        <table className="student-home-timetable" aria-label="Classes by weekday and slot">
          <thead>
            <tr>
              <th scope="col">Slot</th>
              {DAYS.map((day) => (
                <th key={day} scope="col"><abbr title={statusLabel(day)}>{statusLabel(day).slice(0, 3)}</abbr></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SLOT_TIME_PAIRS.map(({ start }, slot) => (
              <tr key={start}>
                <th scope="row">{slotLabels[slot]}<small>{start}</small></th>
                {DAYS.map((day) => (
                  <td key={day}>
                    {cells.get(`${day}-${slot}`)?.map((activity, index) => (
                      <div className="student-home-class" key={index} title={activity.courseName}>
                        <strong>{activity.courseCode}</strong>
                        <small>{statusLabel(activity.type)}{activity.frequency === "BIWEEKLY" && " · Biweekly"}</small>
                        {activity.room && <small>{activity.room}</small>}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {otherActivities.length > 0 && (
        <div className="student-home-other-times">
          <h3>Activities outside standard slots</h3>
          <ul>
            {otherActivities.map((activity, index) => (
              <li key={index}>{activity.courseCode} · {activity.dayName} · {activity.startTime}–{activity.endTime}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export default function AdvisingStudentHomePage({ user, onLogout, loggingOut }) {
  const [schedule, setSchedule] = useState(null);
  const [academicTerm, setAcademicTerm] = useState(null);
  const [notifications, setNotifications] = useState(null);
  const [scheduleError, setScheduleError] = useState(false);
  const [notificationsError, setNotificationsError] = useState(false);

  useEffect(() => {
    let active = true;
    getActiveAcademicTerm()
      .then(({ data }) => { if (active) setAcademicTerm(data.term); })
      .catch(() => {});
    getStudentSchedule()
      .then(({ data }) => { if (active) setSchedule(data); })
      .catch((error) => {
        if (active && error.response?.status !== 403) {
          setScheduleError(true);
        }
      });
    api.get("/api/notifications")
      .then(({ data }) => { if (active) setNotifications(data.notifications); })
      .catch(() => { if (active) setNotificationsError(true); });
    return () => { active = false; };
  }, []);

  const unreadCount = notifications?.filter(({ isRead }) => !isRead).length ?? 0;
  const names = user.fullName.trim().split(/\s+/);
  const hasSchedule = Boolean(schedule?.weeklyActivities?.length);

  return (
    <main className={`student-home-page${hasSchedule ? "" : " student-home-without-timetable"}`}>
      <div className="student-home-shell">
        <header className="student-home-header">
          <div className="student-home-header-section student-home-greeting-notch">
            <div className="student-home-cutout">
              <h1>Welcome back, <span>{names[0]}</span></h1>
            </div>
            <div className="student-home-term">{termLabel(academicTerm)}</div>
          </div>
          <div className="student-home-header-section student-home-nav-notch">
            <div className="student-home-cutout">
              <nav className="student-home-shortcuts" aria-label="Student pages">
                {shortcuts.map(([label, path, icon]) => (
                  <Link key={path} to={path} aria-label={label} aria-current={path === "/home" ? "page" : undefined}>
                    <NavigationIcon path={icon} />
                    <span className="student-home-shortcut-label" aria-hidden="true">{label}</span>
                  </Link>
                ))}
              </nav>
            </div>
          </div>
          <div className="student-home-header-section student-home-profile-notch">
            <div className="student-home-notifications-status">
              {notifications && <span className="student-home-notification-tag">{unreadCount} unread</span>}
            </div>
            <div className="student-home-cutout">
              <details className="student-home-profile">
                <summary aria-label="Open profile menu">{names.slice(0, 2).map((name) => name[0]).join("").toUpperCase()}</summary>
                <div className="student-home-profile-menu">
                  <Link to={profilePath}>My Profile</Link>
                  <button type="button" onClick={onLogout} disabled={loggingOut}>
                    {loggingOut ? "Logging out…" : "Log out"}
                  </button>
                </div>
              </details>
            </div>
          </div>
        </header>

        <div className="student-home-grid">
          <ActionPanel id="schedule" title="Schedule" links={scheduleLinks}>
            {scheduleError && <p className="student-home-message" role="status">Unable to load your schedule.</p>}
          </ActionPanel>
          {hasSchedule && (
            <section className="student-home-panel student-home-week" aria-labelledby="student-home-week-heading">
              <div className="student-home-panel-heading">
                <h2 id="student-home-week-heading">Weekly Schedule</h2>
                <Link to="/my/schedule">Full schedule <span aria-hidden="true">→</span></Link>
              </div>
              <WeeklyTimetable activities={schedule.weeklyActivities} />
            </section>
          )}
          <section className="student-home-panel student-home-notifications" aria-labelledby="student-home-notifications-heading">
            <h2 id="student-home-notifications-heading">Notifications</h2>
            {notificationsError && <p className="student-home-message" role="status">Unable to load notifications.</p>}
            {!notifications && !notificationsError && <p className="student-home-message" role="status">Loading notifications…</p>}
            {notifications?.length === 0 && <p className="student-home-message">You have no notifications.</p>}
            {notifications?.length > 0 && (
              <ul className="student-home-notification-list">
                {notifications.slice(0, 3).map(({ _id, title, message, isRead }) => (
                  <li key={_id}>
                    <strong>
                      {title}
                      <span className={`student-home-notification-tag${isRead ? " is-read" : ""}`}>
                        {isRead ? "Read" : "Unread"}
                      </span>
                    </strong>
                    <p>{message}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="student-home-notifications-footer">
              <Link className="student-home-all-notifications" to={notificationsPath}>
                All notifications
                <NavigationIcon path={forwardArrow} className="student-home-action-arrow" />
              </Link>
            </div>
          </section>
          <ActionPanel id="academic" title="Academic Progress" links={academicLinks} />
          <ActionPanel id="payments" title="Payments & Wallet" links={paymentLinks} />
        </div>
      </div>
    </main>
  );
}
