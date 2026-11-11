import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getStudentSchedule } from "../api/scheduleApi";
import { getApiErrorMessage } from "../api/authApi";
import UiIcon from "../components/UiIcon";
import DeferredDisclosure from "../components/DeferredDisclosure";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TIME = /^\d{2}:\d{2}$/;
const sessionLabel = (type) => type ? type.charAt(0) + type.slice(1).toLowerCase() : "Class";

// Do not ask for a timetable while it is private/in preparation. The endpoint
// independently enforces access to the signed-in student's own schedule.
export default function StudentHomeSchedule({ studentType, status, disclosure = false }) {
  const visible = status === "PROCESSED" || studentType === "ADVISING" && ["READY_FOR_STUDENT_REVIEW", "CHANGE_REQUEST_PENDING"].includes(status);
  if (!visible) return null;
  return disclosure ? <DeferredDisclosure className="student-home-preview" key={`${studentType}:${status}`}
    summary={<>Weekly classes<UiIcon name="chevron" size={16} /></>}><WeeklyClassPreview /></DeferredDisclosure>
    : <WeeklyClassPreview key={`${studentType}:${status}`} />;
}

function WeeklyClassPreview() {
  const [state, setState] = useState({ loading: true, activities: [], error: "" });
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(null);
  useEffect(() => {
    let cancelled = false;
    const invalidResponse = new Error("Invalid timetable response.");
    const fallback = "Unable to load your weekly classes. Please retry.";
    // Share only the in-flight read across StrictMode's effect replay. Settled
    // data is never cached, and Retry always starts a fresh request.
    if (!pending.current) pending.current = getStudentSchedule().finally(() => { pending.current = null; });
    pending.current.then(({ data }) => {
      const activities = data?.weeklyActivities;
      if (!Array.isArray(activities) || activities.some(activity => !activity ||
        !DAYS.includes(activity.dayName) || typeof activity.courseCode !== "string" || !activity.courseCode.trim() ||
        typeof activity.startTime !== "string" || !TIME.test(activity.startTime) ||
        typeof activity.endTime !== "string" || !TIME.test(activity.endTime) ||
        activity.type != null && typeof activity.type !== "string" ||
        activity.room != null && typeof activity.room !== "string" ||
        activity.courseName != null && typeof activity.courseName !== "string")) {
        throw invalidResponse;
      }
      const sorted = [...activities].sort((a, b) => DAYS.indexOf(a.dayName) - DAYS.indexOf(b.dayName) || a.startTime.localeCompare(b.startTime) || a.courseCode.localeCompare(b.courseCode));
      if (!cancelled) setState({ loading: false, activities: sorted, error: "" });
    }).catch(error => {
      if (!cancelled) setState({ loading: false, activities: [], error: error === invalidResponse ? fallback : getApiErrorMessage(error, fallback) });
    });
    return () => { cancelled = true; };
  }, [attempt]);

  return <section className="student-home-schedule" aria-label="Weekly classes" aria-busy={state.loading}>
    <div className="student-home-schedule-heading"><h2>Weekly classes{!state.loading && !state.error && state.activities.length > 3 ? <span className="student-home-class-count" aria-label={`First 3 of ${state.activities.length} scheduled sessions`}>3/{state.activities.length}</span> : null}</h2>
      <Link to="/my/schedule">Full timetable<UiIcon name="arrow" size={14} /></Link>
    </div>
    {state.loading ? <p className="student-home-schedule-state" role="status">Loading classes…</p>
      : state.error ? <div className="student-home-schedule-state is-error" role="alert"><p>{state.error}</p>
        <button className="text-link" type="button" onClick={() => { setState({ loading: true, activities: [], error: "" }); setAttempt(value => value + 1); }}>Retry classes</button>
      </div>
        : state.activities.length ? <>
          <ul className="student-home-classes">{state.activities.slice(0, 3).map((activity, index) =>
            <li key={`${activity.dayName}-${activity.startTime}-${activity.courseCode}-${activity.type}-${index}`}>
              <div className="student-home-class-time"><strong>{activity.dayName}</strong><span>{activity.startTime}–{activity.endTime}</span></div>
              <div className="student-home-class-course"><div className="student-home-class-code"><strong title={activity.courseName || activity.courseCode}>{activity.courseCode}</strong>{activity.frequency === "BIWEEKLY" ? <small title="Every other week">Biweekly</small> : null}</div>
                <span title={`${sessionLabel(activity.type)} · ${activity.room || "Room to be arranged"}`}>{sessionLabel(activity.type)} · {activity.room || "Room to be arranged"}</span>
              </div>
            </li>)}</ul>
        </> : <p className="student-home-schedule-state">No weekly classes have been added to your timetable.</p>}
  </section>;
}
