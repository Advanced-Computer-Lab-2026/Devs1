import { SkeletonLine } from "../components/ContentSkeleton";
import ProfileLabel from "../components/ProfileLabel";
import LogoutLabel from "../components/LogoutLabel";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getPendingWorkDashboard } from "../api/coordinatorApi";
import { getPendingWorkMetrics } from "./pendingWorkMetrics";
import "./adminHome.css";
import "./advisorHome.css";
import "./coordinatorHome.css";
import "./advisingStudentHome.css";
import "./advisingStudentDashboard.css";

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

export default function CoordinatorHomePage({ unreadNotificationCount = 0 }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const navigationRef = useRef(null);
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
      <div className="coordinator-board">
        <header className="coordinator-home-navigation student-home-header-section student-home-nav-notch">
          <div className="student-home-cutout">
            <nav className="advising-home-navigation view-switcher" aria-label="Coordinator pages" ref={navigationRef}>
              <NavLink className="admin-nav-item" to="/home" end>Home</NavLink>
              {[groups[0], groups[2], groups[1], groups[3]].map(({ title, pages }) => (
                <details className="admin-nav-group" key={title} name="coordinator-navigation">
                  <summary className="admin-nav-item">{title}<Icon path="m9 18 6-6-6-6" size={12} /></summary>
                  <ul className="admin-nav-dropdown">
                    {pages.map(([label, , to]) => <li key={to}><Link to={to}>{label}</Link></li>)}
                  </ul>
                </details>
              ))}
            </nav>
          </div>
          <div className="coordinator-home-utilities advisor-utilities-notch">
            <div className="advisor-utilities-cutout">
              <div className="advisor-utilities">
                <Link className="advisor-bell" to="/notifications" aria-label={`My notifications, ${unreadNotificationCount} unread`} title="View your in-app notifications and mark them as read."><Icon path={bell} />{unreadNotificationCount > 0 && <span className="notification-count" aria-hidden="true">{unreadNotificationCount}</span>}</Link>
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

        {groups.map(({ title, pages }, index) => (
          <section className="coordinator-panel" key={title} aria-labelledby={`coordinator-section-${index}`}>
            <div className="advisor-utilities-row">
              <div className="advisor-utilities-fill">
                <h2 id={`coordinator-section-${index}`}>{title}</h2>
              </div>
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
