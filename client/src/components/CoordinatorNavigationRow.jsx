import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import AdvisingStudentNavigationRow from "./AdvisingStudentNavigationRow";
import { COORDINATOR_NAVIGATION_GROUPS } from "./coordinatorNavigation";
import { useAdvisorNavigation } from "./advisorNavigationContext";
import ProfileLabel from "./ProfileLabel";
import LogoutLabel from "./LogoutLabel";
import "./coordinatorNavigationIsland.css";

export default function CoordinatorNavigationRow({ home = false }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const { unreadCount } = useAdvisorNavigation();
  const initials = user.fullName.trim().replace(/^dr\.?\s+/i, "").split(/\s+/).slice(0, 2).map(name => name[0]).join("").toUpperCase() || "C";
  const handleLogout = async () => { setLoggingOut(true); try { await logout(); } finally { navigate("/login", { replace: true }); } };
  return <>
    {!home && <div className="coordinator-island-mobile-utilities"><div className="coordinator-island-utilities-inner">
      <Link className="coordinator-island-bell" to="/notifications" aria-label={`My notifications, ${unreadCount} unread`}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
        {unreadCount > 0 && <span className="notification-count" aria-hidden="true">{unreadCount}</span>}
      </Link>
      <details className="student-home-profile coordinator-island-profile"><summary aria-label="Open profile menu">{initials}</summary>
        <div className="student-home-profile-menu"><Link to="/my/profile"><ProfileLabel /></Link><button type="button" onClick={handleLogout} disabled={loggingOut}><LogoutLabel loading={loggingOut} /></button></div>
      </details>
    </div></div>}
    <AdvisingStudentNavigationRow groups={COORDINATOR_NAVIGATION_GROUPS} label="Coordinator pages" />
  </>;
}
