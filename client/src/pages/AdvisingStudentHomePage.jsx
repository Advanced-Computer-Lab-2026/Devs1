import ContentSkeleton, { SkeletonCourseItems } from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { termLabel } from "./advisingFormat";
import DashboardNotifications from "./DashboardNotifications";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./advisingStudentDashboard.css";
import "./directoryScrollbar.css";

const scheduleLinks = [
  ["My Schedule", "/my/schedule", "M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 4v4m8-4v4M4 11h16m-12 4h2m4 0h2"],
  ["Scheduling Preferences", "/my/scheduling-preferences", "M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4"],
  ["My Slot-Change Requests", "/my/slot-change-requests", "M4 8h16m-3-3 3 3-3 3M20 16H4m3-3-3 3 3 3"],
];
const academicLinks = [
  ["My Academic History", "/my/academic-history", "M7 4h7l5 5v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm7 0v5h5M9 12h6m-6 4h6"],
  ["Graduation Plans & Exit Exams", "/my/graduation-plans-and-exit-exams", "m4 9 8-4 8 4-8 4-8-4Zm3 2v5c3 2 7 2 10 0v-5m3-2v6"],
];
const paymentLinks = [
  ["Extra-Hours Requests", "/my/extra-hours-requests", "M13 4a8 8 0 1 0 7 9M11 8v4l3 2m3-10v6m-3-3h6"],
  ["Payments & Deferred Charges", "/my/payment-history", "M6 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm-2 4h16m-12 4h3"],
  ["My Wallet", "/my/wallet", "M4 8l12-4v4M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8h2Zm14 4h-4a2 2 0 0 0 0 4h4"],
];
const forwardArrow = "M5 12h14m-5-5 5 5-5 5";
const navigationGroups = [
  ["Schedule", scheduleLinks],
  ["Academic", academicLinks],
  ["Payments", paymentLinks],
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

export default function AdvisingStudentHomePage({ user, onLogout, loggingOut }) {
  const [schedule, setSchedule] = useState(null);
  const [academicTerm, setAcademicTerm] = useState(null);
  const [scheduleError, setScheduleError] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const navigationRef = useRef(null);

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
      })
      .finally(() => { if (active) setScheduleLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const navigation = navigationRef.current;
    const closeOutside = (event) => {
      const openMenu = navigation.querySelector("details[open]");
      if (openMenu && !openMenu.contains(event.target)) openMenu.open = false;
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      const openMenu = navigation.querySelector("details[open]");
      if (!openMenu) return;
      openMenu.open = false;
      openMenu.querySelector("summary").focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    navigation.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      navigation.removeEventListener("keydown", closeOnEscape);
    };
  }, []);
  const names = user.fullName.trim().split(/\s+/);

  return (
    <main className="student-home-page advising-student-dashboard">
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
              <nav className="advising-home-navigation view-switcher" aria-label="Student pages" ref={navigationRef}>
                <NavLink className="admin-nav-item" to="/home" end>Home</NavLink>
                {navigationGroups.map(([label, links]) => (
                  <details className="admin-nav-group" key={label} name="student-navigation">
                    <summary className="admin-nav-item">
                      {label}
                      <NavigationIcon path="m9 18 6-6-6-6" />
                    </summary>
                    <ul className="admin-nav-dropdown">
                      {links.map(([linkLabel, path]) => (
                        <li key={path}><Link to={path}>{linkLabel}</Link></li>
                      ))}
                    </ul>
                  </details>
                ))}
              </nav>
            </div>
            <Link className="advising-home-full-schedule" to="/my/schedule">Full schedule <span aria-hidden="true">→</span></Link>
          </div>
        </header>

        <div className="student-home-grid">
          <ActionPanel id="schedule" title="Schedule" links={scheduleLinks} />
          <section className="student-home-panel student-home-week" aria-label="Schedule">
            {scheduleError && <p className="student-home-message" role="status">Unable to load your schedule.</p>}
            {scheduleLoading && <ContentSkeleton variant="timetable" label="Loading your schedule..." />}
            {!scheduleLoading && <StudentWeeklyTimetable
              activities={schedule?.weeklyActivities ?? []}
              daysOff={schedule?.scheduleId ? schedule.daysOff : undefined}
              showEndTimes
            />}
            <section className="standard-student-courses directory-scrollbar" aria-labelledby="advising-student-courses-heading">
              <h2 id="advising-student-courses-heading">Registered courses</h2>
              {scheduleLoading ? <SkeletonCourseItems /> : schedule?.courses?.length > 0 ? (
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
          </section>
          <DashboardNotifications
            className="student-home-notifications"
            initials={names.slice(0, 2).map((name) => name[0]).join("").toUpperCase()}
            onLogout={onLogout}
            loggingOut={loggingOut}
          />
          <ActionPanel id="academic" title="Academic Progress" links={academicLinks} />
          <ActionPanel id="payments" title="Payments & Wallet" links={paymentLinks} />
        </div>
      </div>
    </main>
  );
}
