import { Link } from "react-router-dom";
import ThemeToggle from "./ThemeToggle";
import WorkspaceNavigation from "./WorkspaceNavigation";

export default function WorkspaceSidebar({ user, onLogout, logoutLoading = false }) {
  return (
    <aside className="workspace-sidebar">
      <Link className="sidebar-brand" to="/home" aria-label="University Schedule Management System home">
        <span className="brand-mark" aria-hidden="true"><span>U</span></span>
        <span className="sidebar-brand-copy">
          <strong>GUC</strong>
          <small>UNIVERSITY WORKSPACE</small>
        </span>
      </Link>

      <div className="sidebar-campus-label">
        <span className="campus-emblem" aria-hidden="true">G</span>
        <span>Campus services</span>
        <span className="campus-state-dot" aria-label="Online" />
      </div>

      <WorkspaceNavigation user={user} className="sidebar-navigation" />

      <div className="sidebar-footer">
        <div className="sidebar-appearance">
          <div>
            <span className="sidebar-footer-label">APPEARANCE</span>
            <span className="sidebar-footer-hint">Choose your theme</span>
          </div>
          <ThemeToggle />
        </div>
        <div className="sidebar-profile">
          <span className="sidebar-avatar" aria-hidden="true">{user?.fullName?.charAt(0) || "U"}</span>
          <span className="sidebar-profile-copy">
            <strong>{user?.fullName || "University user"}</strong>
            <small>{user?.role || "Account"}</small>
          </span>
          <span className="sidebar-profile-status" aria-label="Active account" />
        </div>
        <button className="sidebar-logout" type="button" onClick={onLogout} disabled={logoutLoading}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5" />
            <path d="M14 16l4-4-4-4M18 12H9" />
          </svg>
          <span>{logoutLoading ? "Signing out…" : "Sign out"}</span>
        </button>
      </div>
    </aside>
  );
}
