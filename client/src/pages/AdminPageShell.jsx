import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { ADMIN_ROLE } from "./courseOfferingConstants";
import WorkspaceSidebar from "./WorkspaceSidebar";
import "./courseOffering.css";

export default function AdminPageShell({ eyebrow, title, description, actions, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  if (user?.role !== ADMIN_ROLE) {
    return (
      <main className="home-shell app-shell">
        <WorkspaceSidebar user={user} onLogout={handleLogout} />
        <div className="app-main">
          <header className="app-topbar">
            <div className="topbar-context"><span className="topbar-label">GUC · CAMPUS SERVICES</span><span className="topbar-separator">/</span><span className="topbar-current">Restricted area</span></div>
          </header>
          <section className="admin-content">
            <p className="kicker">RESTRICTED AREA</p>
            <h1 className="admin-title">Administrator only.</h1>
            <p className="home-intro">Course offerings can only be created and maintained by an Administrator account.</p>
            <Link className="restricted-home-link" to="/home">Return to your dashboard <span aria-hidden="true">→</span></Link>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="home-shell app-shell">
      <WorkspaceSidebar user={user} onLogout={handleLogout} />
      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-context">
            <span className="topbar-label">GUC · ACADEMIC OPERATIONS</span>
            <span className="topbar-separator">/</span>
            <span className="topbar-current">Administrator workspace</span>
          </div>
          <div className="topbar-status"><span className="campus-state-dot" /> Private session</div>
        </header>
        <section className="admin-content">
          <div className="admin-page-heading">
            <div>
              <p className="kicker">{eyebrow}</p>
              <h1 className="admin-title">{title}</h1>
            </div>
            {actions ? <div className="admin-page-heading-actions">{actions}</div> : null}
          </div>
          {description ? <p className="home-intro">{description}</p> : null}
          {children}
        </section>
      </div>
    </main>
  );
}