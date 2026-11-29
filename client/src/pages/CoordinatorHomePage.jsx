import { SkeletonLine } from "../components/ContentSkeleton";
import ProfileLabel from "../components/ProfileLabel";
import LogoutLabel from "../components/LogoutLabel";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getPendingWorkDashboard } from "../api/coordinatorApi";
import { getPendingWorkMetrics } from "./pendingWorkMetrics";
import CoordinatorNavigationRow from "../components/CoordinatorNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import "./adminHome.css";
import "./advisorHome.css";
import "./coordinatorHome.css";
import "./advisingStudentHome.css";
import "./advisingStudentDashboard.css";

const bell = "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4";

function Icon({ path, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function PendingWorkOverview() {
  const [state, setState] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getPendingWorkDashboard()
      .then(({ data }) => { if (!cancelled) setState(data); })
      .catch(() => { if (!cancelled) setState({ error: true }); });
    return () => { cancelled = true; };
  }, []);

  const metrics = getPendingWorkMetrics(state?.summary || { studentCount: 0, withPendingWork: 0, requestsAwaitingAction: 0, waitingOn: {} });
  const maximum = Math.max(1, ...metrics.map(([, count]) => count));
  const requestGroups = state?.groups?.byRequestType ?? [];
  const attention = [
    ["Mandatory-course removals", requestGroups.find(group => group.key === "MANDATORY_REMOVAL")?.count ?? 0],
    ["Extra-hours approvals", requestGroups.find(group => group.key === "EXTRA_HOURS_APPROVAL")?.count ?? 0],
    ["Slot-change requests (Advisor or Coordinator)", requestGroups.find(group => group.key === "SLOT_CHANGE")?.count ?? 0],
    ["Advising students without an advisor", state?.groups?.byAdvisor?.find(group => group.key === "UNASSIGNED")?.studentCount ?? 0],
  ];

  return (
    <>
      <section className="coordinator-panel" aria-labelledby="coordinator-attention">
        <h2 id="coordinator-attention">Needs attention</h2>
        {state?.error ? <p role="status">Could not load pending work.</p> : (
          <dl className="coordinator-attention-list" aria-busy={!state}>
            {attention.map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{state ? count : <SkeletonLine width="20px" />}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className="coordinator-panel" aria-labelledby="coordinator-workflow">
        <h2 id="coordinator-workflow">Workflow overview</h2>
        {state?.error ? <p>Could not load workflow totals.</p> : (
          <dl className="coordinator-pending-chart" aria-label="Pending work totals" aria-busy={!state}>
            {metrics.map(([label, count]) => (
              <div key={label} className="coordinator-pending-bar">
                <dt>{label}</dt>
                <dd style={{ "--pending-bar-height": `${state ? count / maximum * 100 : 45}%` }}>
                  <span className="coordinator-pending-track" aria-hidden="true">
                    <span className={!state ? "skeleton-block" : undefined} />
                  </span>
                  <strong>{state ? count : <SkeletonLine width="20px" />}</strong>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </>
  );
}

export default function CoordinatorHomePage({ unreadNotificationCount = 0 }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const island = useAdvisorNavigation();
  const notificationCount = island?.enabled ? island.unreadCount : unreadNotificationCount;
  const initials = user.fullName.trim().replace(/^dr\.?\s+/i, "").split(/\s+/).slice(0, 2).map((name) => name[0]).join("").toUpperCase() || "C";

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      navigate("/login", { replace: true });
    }
  };

  return (
    <main className="admin-home-page page advisor-home-page coordinator-home-page advisor-island-page coordinator-island-page">
      <div className="coordinator-board">
        <header className="coordinator-home-navigation student-home-header-section student-home-nav-notch">
          <div className="coordinator-home-navigation-left">
          <CoordinatorNavigationRow home />
          </div>
          <div className="coordinator-home-utilities advisor-utilities-notch">
            <div className="advisor-utilities-cutout">
              <div className="advisor-utilities">
                <Link className="advisor-bell" to="/notifications" aria-label={`My notifications, ${notificationCount} unread`} title="View your in-app notifications and mark them as read."><Icon path={bell} />{notificationCount > 0 && <span className="notification-count" aria-hidden="true">{notificationCount}</span>}</Link>
                <details className="advisor-profile student-home-profile">
                  <summary aria-label="Open profile menu">{initials}</summary>
                  <div className="student-home-profile-menu">
                    <Link to="/my/profile"><ProfileLabel /></Link>
                    <button type="button" onClick={handleLogout} disabled={loggingOut}><LogoutLabel loading={loggingOut} /></button>
                  </div>
                </details>
              </div>
            </div>
          </div>
        </header>

        <PendingWorkOverview />
      </div>
    </main>
  );
}
