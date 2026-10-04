import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import WorkspaceSidebar from "./WorkspaceSidebar";
import "./courseOffering.css";
import "./advising.css";

// Shared frame for signed-in pages keeps navigation, appearance, and session
// controls in the same place while each page keeps its own workflow.
export default function AppPageShell({ eyebrow, title, description, backTo, backLabel, actions, wide = false, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <main className="home-shell app-shell">
      <WorkspaceSidebar user={user} onLogout={handleLogout} />
      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-context">
            <span className="topbar-label">GUC · STUDENT SERVICES</span>
            <span className="topbar-separator">/</span>
            <span className="topbar-current">{user?.role?.toLowerCase()} workspace</span>
          </div>
          <div className="topbar-status"><span className="campus-state-dot" /> Private session</div>
        </header>
        <section className={`admin-content${wide ? " is-wide" : ""}`}>
          {backTo ? (
            <Link className="text-link back-link" to={backTo}>
              <span aria-hidden="true">&larr;</span> {backLabel || "Back"}
            </Link>
          ) : null}
          <div className="page-heading">
            <div>
              <p className="kicker">{eyebrow}</p>
              <h1 className="admin-title">{title}</h1>
            </div>
            {actions ? <div className="page-heading-actions">{actions}</div> : null}
          </div>
          {description ? <p className="page-description">{description}</p> : null}
          {children}
        </section>
      </div>
    </main>
  );
}