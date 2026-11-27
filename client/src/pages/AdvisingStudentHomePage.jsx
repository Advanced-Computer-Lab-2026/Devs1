import { SkeletonLine } from "../components/ContentSkeleton";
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
  ["My Schedule", "/my/schedule"],
  ["Scheduling Preferences", "/my/scheduling-preferences"],
  ["My Slot-Change Requests", "/my/slot-change-requests"],
];
const academicLinks = [
  ["My Academic History", "/my/academic-history"],
  ["Graduation Plans & Exit Exams", "/my/graduation-plans-and-exit-exams", "m4 9 8-4 8 4-8 4-8-4Zm3 2v5c3 2 7 2 10 0v-5m3-2v6"],
];
const paymentLinks = [
  ["Extra-Hours Requests", "/my/extra-hours-requests"],
  ["Payments & Deferred Charges", "/my/payment-history"],
  ["My Wallet", "/my/wallet"],
];
const navigationGroups = [
  ["Schedule", scheduleLinks],
  ["Academic", academicLinks],
  ["Payments", paymentLinks],
];

function NavigationIcon({ path }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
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
          <section className="student-home-panel student-home-week" aria-label="Schedule">
            {scheduleError && <p className="student-home-message" role="status">Unable to load your schedule.</p>}
            {scheduleLoading && <span className="skeleton-status" role="status">Loading your schedule...</span>}
            <StudentWeeklyTimetable
              activities={schedule?.weeklyActivities ?? []}
              daysOff={schedule?.scheduleId ? schedule.daysOff : undefined}
              showEndTimes
              loading={scheduleLoading}
            />
            <section className="standard-student-courses directory-scrollbar" aria-labelledby="advising-student-courses-heading" aria-busy={scheduleLoading}>
              <h2 id="advising-student-courses-heading">Registered courses</h2>
              {scheduleLoading || schedule?.courses?.length > 0 ? (
                <ul className={`standard-student-course-list${scheduleLoading ? " is-loading" : ""}`}>
                  {scheduleLoading ? Array.from({ length: 6 }, (_, index) => (
                    <li key={index} aria-hidden="true">
                      <strong><SkeletonLine width="56%" /></strong>
                      <span><SkeletonLine width="84%" /></span>
                      <small><SkeletonLine width="42%" /></small>
                    </li>
                  )) : schedule.courses.map((course) => (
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
            skeletonCards={6}
            className="student-home-notifications"
            initials={names.slice(0, 2).map((name) => name[0]).join("").toUpperCase()}
            onLogout={onLogout}
            loggingOut={loggingOut}
          />
        </div>
      </div>
    </main>
  );
}
