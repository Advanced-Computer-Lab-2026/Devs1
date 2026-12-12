import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { getMyEvents } from "../api/eventApi";
import { termLabel } from "./advisingFormat";
import DashboardNotifications from "./DashboardNotifications";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import DashboardUpcomingEvents from "../components/DashboardUpcomingEvents";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./advisingStudentDashboard.css";
import "./directoryScrollbar.css";

export default function AdvisingStudentHomePage({ user, onLogout, loggingOut }) {
  const [schedule, setSchedule] = useState(null);
  const [academicTerm, setAcademicTerm] = useState(null);
  const [events, setEvents] = useState(null);
  const [calendarStatus, setCalendarStatus] = useState("DISCONNECTED");
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState("");
  const [scheduleError, setScheduleError] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [termLoading, setTermLoading] = useState(true);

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
    let active = true;
    getActiveAcademicTerm()
      .then(({ data }) => { if (active) setAcademicTerm(data.term); })
      .catch(() => {})
      .finally(() => { if (active) setTermLoading(false); });
    getStudentSchedule()
      .then(({ data }) => { if (active) setSchedule(data); })
      .catch((error) => {
        if (active && error.response?.status !== 403) {
          setScheduleError(true);
        }
      })
      .finally(() => { if (active) setScheduleLoading(false); });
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
      .finally(() => { if (active) setEventsLoading(false); });
    return () => { active = false; };
  }, []);

  const courseDetails = useMemo(
    () => Object.fromEntries((schedule?.courses ?? []).map((course) => [course.courseId, course])),
    [schedule?.courses]
  );

  const names = user.fullName.trim().split(/\s+/);

  return (
    <main className="student-home-page advising-student-dashboard advisor-island-page advising-student-island-page" data-login-warning-ready={!scheduleLoading && !termLoading}>
      <div className="student-home-shell">
        <h1 className="visually-hidden">Home</h1>
        <header className="student-home-header">
          <div className="student-home-header-section student-home-nav-notch">
            <AdvisingStudentNavigationRow />
            <div className="advising-student-home-header-details">
              <div className="student-home-term">{termLabel(academicTerm)}</div>
              <Link className="advising-home-full-schedule" to="/my/schedule">Full schedule <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </header>

        <div className="student-home-grid">
          <section className="student-home-panel student-home-week" aria-label="Schedule and upcoming events">
            <div className="student-home-calendar-zone">
              {scheduleError && <p className="student-home-message" role="status">Unable to load your schedule.</p>}
              {scheduleLoading && <span className="skeleton-status" role="status">Loading your schedule...</span>}
              <StudentWeeklyTimetable
                activities={schedule?.weeklyActivities ?? []}
                daysOff={schedule?.scheduleId ? schedule.daysOff : undefined}
                courseDetails={courseDetails}
                showEndTimes
                loading={scheduleLoading}
              />
            </div>
            <DashboardUpcomingEvents
              events={events}
              loading={eventsLoading}
              error={eventsError}
              calendarStatus={calendarStatus}
              courses={schedule?.courses ?? []}
              onEventsChanged={loadUpcomingEvents}
            />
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
