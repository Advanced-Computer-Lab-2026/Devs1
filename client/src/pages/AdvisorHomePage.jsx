import { SkeletonLine } from "../components/ContentSkeleton";
import ProfileLabel from "../components/ProfileLabel";
import LogoutLabel from "../components/LogoutLabel";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { listAdvisingStudents } from "../api/advisingApi";
import { getMyAdvisorGraduationPlans } from "../api/graduationPlanApi";
import { listSlotChangeRequests } from "../api/slotChangeApi";
import { getApiErrorMessage } from "../api/authApi";
import { termLabel } from "./advisingFormat";
import "./adminHome.css";
import "./advisingStudentHome.css";
import "./advisorHome.css";

const destinations = [
  ["Advising students", "/advising/students"],
  ["Graduation plans", "/advising/graduation-plans"],
  ["Slot-change requests", "/advising/slot-change-requests"],
];

function Metric({ label, value, loading = false }) {
  return <div className="advisor-metric"><dt>{label}</dt><dd className="advisor-value">{value ?? (loading ? <SkeletonLine width="2ch" /> : "—")}</dd></div>;
}

const waitingRoles = [
  ["ADVISOR", "Advisor"],
  ["COORDINATOR", "Coordinator"],
  ["STUDENT", "Student"],
];

function AdvisingWorkload({ students = [], loading }) {
  const counts = { ADVISOR: 0, COORDINATOR: 0, STUDENT: 0 };
  for (const student of students) {
    const role = student.workflow?.waitingOn;
    if (student.isMyStudent && Object.hasOwn(counts, role)) counts[role] += 1;
  }
  const maxCount = Math.max(1, ...Object.values(counts));

  return (
    <section className="advisor-workload" aria-labelledby="advisor-workload-title">
      <h2 id="advisor-workload-title">Who needs to act?</h2>
      <p>Students assigned to me</p>
      <ul>
        {waitingRoles.map(([role, label]) => (
          <li className="advisor-workload-row" key={role}>
            <span className="advisor-workload-label">{label}</span>
            <strong className="advisor-workload-count advisor-value">
              {loading ? <SkeletonLine width="1ch" /> : counts[role]}
            </strong>
            <div className="advisor-workload-track" aria-hidden="true">
              {loading ? <SkeletonLine className="advisor-workload-bar-placeholder" />
                : <span style={{ height: `${(counts[role] / maxCount) * 100}%` }} />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LoadState({ state }) {
  if (state.error) return <p className="advisor-load-error" role="alert">{state.error}</p>;
  if (!state.data) return <p className="skeleton-status" role="status">Loading overview…</p>;
  return null;
}

export default function AdvisorHomePage({ unreadNotificationCount = 0 }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [students, setStudents] = useState({ data: null, error: "" });
  const [plans, setPlans] = useState({ data: null, error: "" });
  const [slots, setSlots] = useState({ data: null, error: "" });
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (request, setter, message) => {
      try {
        const { data } = await request();
        if (!cancelled) setter({ data, error: "" });
      } catch (error) {
        if (!cancelled) setter({ data: null, error: getApiErrorMessage(error, message) });
      }
    };
    load(listAdvisingStudents, setStudents, "Unable to load advising students.");
    load(getMyAdvisorGraduationPlans, setPlans, "Unable to load graduation plans.");
    load(listSlotChangeRequests, setSlots, "Unable to load slot-change requests.");
    return () => { cancelled = true; };
  }, []);

  const handleLogout = async () => {
    setLoggingOut(true);
    try { await logout(); } finally { navigate("/login", { replace: true }); }
  };
  const requests = slots.data?.requests;
  const avatarName = user?.fullName?.trim().replace(/^dr\.?\s+/i, "");
  const initials = avatarName?.split(/\s+/).slice(0, 2).map((name) => name[0]).join("").toUpperCase() || "A";

  return <main className="admin-home-page page advisor-home-page">
    <div className="advisor-board">
      <section className="advisor-students" aria-labelledby="advisor-students-title">
        <div className="advisor-nav-row">
          <div className="advisor-nav-notch">
            <div className="advisor-nav-cutout">
              <nav className="advisor-nav" aria-label="Advisor pages">
                {destinations.map(([label, to]) => <Link key={to} to={to}>{label}</Link>)}
              </nav>
            </div>
          </div>
          <div className="advisor-nav-fill" />
        </div>
        <div className="advisor-card-body advisor-students-body">
          <h1 id="advisor-students-title">Advising Students</h1>
          <div className="advisor-term"><span className="advisor-status-dot" /><span>Current term</span>
            <strong className="advisor-value">
              {students.data ? termLabel(students.data.academicTerm) || "No current term"
                : students.error ? "—" : <SkeletonLine width="15ch" />}
            </strong>
          </div>
          <LoadState state={students} />
          <dl className="advisor-student-metrics">
            <Metric loading={!students.data && !students.error} label="Advising students" value={students.data?.total} />
            <Metric loading={!students.data && !students.error} label="Assigned to me" value={students.data?.summary.assignedToMe} />
            <Metric loading={!students.data && !students.error} label="Waiting on a step" value={students.data?.summary.waitingOnStep} />
          </dl>
          {!students.error && <AdvisingWorkload students={students.data?.students} loading={!students.data} />}
        </div>
      </section>

      <section className="advisor-plans" aria-labelledby="advisor-plans-title">
        <div className="advisor-utilities-row">
          <div className="advisor-utilities-fill">
            <h2 id="advisor-plans-title">Graduation Plans</h2>
          </div>
          <div className="advisor-utilities-notch"><div className="advisor-utilities-cutout"><div className="advisor-utilities">
            <Link className="advisor-bell" to="/notifications" aria-label={`My notifications, ${unreadNotificationCount} unread`}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>{unreadNotificationCount > 0 && <span className="notification-count" aria-hidden="true">{unreadNotificationCount}</span>}</Link>
            <details className="advisor-profile">
              <summary aria-label="Open profile menu">{initials}</summary>
              <div className="student-home-profile-menu advisor-profile-menu">
                <Link to="/my/profile"><ProfileLabel /></Link>
                <button type="button" onClick={handleLogout} disabled={loggingOut}><LogoutLabel loading={loggingOut} /></button>
              </div>
            </details>
          </div></div></div>
        </div>
        <div className="advisor-card-body advisor-plans-body">
          <LoadState state={plans} />
          <dl className="advisor-plan-metrics">
            <Metric loading={!plans.data && !plans.error} label="Unsubmitted plans" value={plans.data?.students.length} />
            <Metric loading={!plans.data && !plans.error} label="Submitted plans" value={plans.data?.submitted.length} />
          </dl>
        </div>
      </section>

      <section className="advisor-card-body advisor-slots" aria-labelledby="advisor-slots-title">
        <h2 id="advisor-slots-title">Slot-Change Requests</h2>
        <LoadState state={slots} />
        <dl className="advisor-slot-metrics">
          <Metric loading={!slots.data && !slots.error} label="Total requests" value={slots.data?.count} />
          {["Pending", "Approved", "Rejected", "Withdrawn"].map((status) => <Metric loading={!slots.data && !slots.error} key={status} label={status} value={requests?.filter((request) => request.status === status.toUpperCase()).length} />)}
        </dl>
      </section>
    </div>
  </main>;
}
