import { SkeletonLine } from "../components/ContentSkeleton";
import ProfileLabel from "../components/ProfileLabel";
import LogoutLabel from "../components/LogoutLabel";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getPendingWorkDashboard } from "../api/coordinatorApi";
import { getPendingWorkMetrics } from "./pendingWorkMetrics";
import "./adminHome.css";
import "./advisorHome.css";
import "./coordinatorHome.css";

const groups = [
  {
    title: "Action Required",
    pages: [
      ["Pending work", "View Dashboard", "/coordinator/pending-work", "M8 3h8l2 2h2v16H4V5h2l2-2Zm4 5v5m0 3v1"],
      ["Mandatory-course removals", "View Requests", "/coordinator/mandatory-course-removal-requests", "M5 3h10l4 4v14H5zM9 13h6"],
    ],
  },
  {
    title: "Schedules",
    pages: [
      ["Schedule activity history", "View Audit History", "/coordinator/schedule-history", "M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"],
      ["Standard Schedule Templates", "Manage Templates", "/coordinator/standard-schedules", "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4m-7 3v11m6-11v11"],
      ["Slot-Change Requests", "View Requests", "/advising/slot-change-requests", "M3 8h17m-4-4 4 4-4 4m5 4H4m4-4-4 4 4 4"],
    ],
  },
  {
    title: "Students",
    pages: [
      ["Student Directory", "View Students", "/coordinator/students", "M5 3h15v18H5zM3 7h4m-4 5h4m-4 5h4m3-1h7m-5-7a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z"],
      ["Advising Students", "View Students", "/advising/students", "M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m3-7a5 5 0 0 1 3 5v2M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm4-3a3 3 0 0 1 0 6"],
      ["Graduation Plans", "View Plans", "/coordinator/graduation-plans", "m2 9 10-5 10 5-10 5-10-5Zm4 2v6c4 3 8 3 12 0v-6m4-2v7"],
    ],
  },
  {
    title: "Extra Hours",
    pages: [
      ["Extra-hours requests", "View Requests", "/coordinator/extra-hours-requests", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v10m-5-5h10"],
      ["Extra-hours Financial Records", "View Financial Records", "/financial-records", "M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2V3Zm4 6h6m-6 5h6"],
    ],
  },
];

const railPages = [groups[0], groups[2], groups[1], groups[3]].flatMap(({ pages }) => pages);

const home = "m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7";
const arrow = "M4 12h16m-7-7 7 7-7 7";
const bell = "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4";

function Icon({ path, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function PendingWorkChart() {
  const [state, setState] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getPendingWorkDashboard()
      .then(({ data }) => { if (!cancelled) setState({ summary: data.summary }); })
      .catch(() => { if (!cancelled) setState({ error: true }); });
    return () => { cancelled = true; };
  }, []);

  if (state?.error) return <p className="coordinator-pending-note" role="status">Pending work totals are unavailable.</p>;

  const metrics = getPendingWorkMetrics(state?.summary || { studentCount: 0, withPendingWork: 0, requestsAwaitingAction: 0, waitingOn: {} });
  const maximum = Math.max(1, ...metrics.map(([, count]) => count));

  return (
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
  );
}

export default function CoordinatorHomePage({ newNotificationCount = 0 }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [railLabel, setRailLabel] = useState(null);

  const showRailLabel = ({ currentTarget }) => {
    const { left, right, top, bottom, width, height } = currentTarget.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const below = right + 220 > viewportWidth;
    setRailLabel({
      text: currentTarget.getAttribute("aria-label"),
      below,
      left: below ? Math.max(104, Math.min(left + width / 2, viewportWidth - 104)) : right + 8,
      top: below ? bottom + 8 : top + height / 2,
    });
  };

  const railLabelEvents = {
    onMouseEnter: showRailLabel,
    onMouseLeave: () => setRailLabel(null),
    onFocus: showRailLabel,
    onBlur: () => setRailLabel(null),
  };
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
    <main className="admin-home-page page advisor-home-page coordinator-home-page">
      <div className="coordinator-board" style={{ "--coordinator-rail-items": railPages.length + 1 }}>
        <nav className="coordinator-rail" aria-label="Coordinator pages" onScroll={() => setRailLabel(null)}>
          <Link to="/home" aria-label="Home" aria-current="page" {...railLabelEvents}><Icon path={home} /></Link>
          {railPages.map(([label, , to, icon]) => (
            <Link key={to} to={to} aria-label={label} {...railLabelEvents}><Icon path={icon} /></Link>
          ))}
        </nav>
        {railLabel && (
          <span
            key={railLabel.text}
            className={railLabel.below ? "coordinator-rail-label coordinator-rail-label-below" : "coordinator-rail-label"}
            style={{ left: railLabel.left, top: railLabel.top }}
            aria-hidden="true"
          >
            {railLabel.text}
          </span>
        )}

        {groups.map(({ title, pages }, index) => (
          <section className={index === 1 ? "coordinator-panel coordinator-schedules" : "coordinator-panel"} key={title} aria-labelledby={`coordinator-section-${index}`}>
            <div className="advisor-utilities-row">
              <div className="advisor-utilities-fill">
                <h2 id={`coordinator-section-${index}`}>{title}</h2>
              </div>
              {index === 1 && (
                <div className="advisor-utilities-notch">
                  <div className="advisor-utilities-cutout">
                    <div className="advisor-utilities">
                      <Link className="advisor-bell" to="/notifications" aria-label="My Notifications" title="View your in-app notifications and mark them as read."><Icon path={bell} />{newNotificationCount > 0 && <span className="notification-count">{Math.min(newNotificationCount, 99)}{newNotificationCount > 99 ? "+" : ""}</span>}</Link>
                      <details className="advisor-profile">
                        <summary aria-label="Open profile menu">{initials}</summary>
                        <div className="advisor-profile-menu">
                          <strong>{user.fullName}</strong>
                          <span>{user.email}</span>
                          <small>COORDINATOR</small>
                          <Link to="/my/profile"><ProfileLabel /> <Icon path={arrow} /></Link>
                          <p>View your account information and role-specific details.</p>
                          <button type="button" onClick={handleLogout} disabled={loggingOut}><LogoutLabel loading={loggingOut} /></button>
                        </div>
                      </details>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <ul className={index === 0 ? "coordinator-links coordinator-action-links" : "coordinator-links"}>
              {pages.map(([label, action, to, icon]) => (
                <li key={to}>
                  <Link to={to} aria-labelledby={`${to}-label ${to}-action`}>
                    <span className="coordinator-link-icon"><Icon path={icon} /></span>
                    <span className="coordinator-link-copy">
                      <strong id={`${to}-label`}>{label}</strong>
                      <span className="coordinator-link-action" id={`${to}-action`}>{action} <Icon path={arrow} size={16} /></span>
                    </span>
                  </Link>
                </li>
              ))}
              {index === 0 && <li className="coordinator-pending-summary"><PendingWorkChart /></li>}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
