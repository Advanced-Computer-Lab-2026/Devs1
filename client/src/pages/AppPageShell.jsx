import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import "./courseOffering.css";
import "./advising.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

// Page frame for any signed-in role. Every page gets an explicit back link so
// navigation never depends on the browser's back button.
export default function AppPageShell({ eyebrow, title, description, backTo, backLabel, actions, wide = false, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <main className="home-shell">
      <header className="home-header">
        <Link className="home-brand" to="/home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
        <div className="home-header-actions">
          <span className="secure-label"><span className="status-dot" /> {user?.role}</span>
          <button className="primary-button logout-button" type="button" onClick={handleLogout}>
            <span aria-hidden="true">←</span>Log out
          </button>
        </div>
      </header>
      <section className={`admin-content${wide ? " is-wide" : ""}`}>
        {backTo ? (
          <Link className="text-link back-link" to={backTo}>
            <span aria-hidden="true">←</span> {backLabel || "Back"}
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
    </main>
  );
}
