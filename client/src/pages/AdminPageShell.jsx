import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { ADMIN_ROLE } from "./courseOfferingConstants";
import "./courseOffering.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

export default function AdminPageShell({ eyebrow, title, description, actions, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  if (user?.role !== ADMIN_ROLE) {
    return (
      <main className="home-shell">
        <header className="home-header">
          <Link className="home-brand" to="/home">
            <BrandMark />
            <span>University Schedule<br /><strong>Management System</strong></span>
          </Link>
        </header>
        <section className="admin-content">
          <p className="kicker">RESTRICTED AREA</p>
          <h1 className="admin-title">Administrator only.</h1>
          <p className="home-intro">
            Course offerings can only be created and maintained by an Administrator account.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="home-shell">
      <header className="home-header">
        <Link className="home-brand" to="/home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
        <div className="home-header-actions">
          {actions}
          <span className="secure-label"><span className="status-dot" /> {user.role}</span>
          <button className="primary-button logout-button" type="button" onClick={handleLogout}>
            <span aria-hidden="true">←</span>Log out
          </button>
        </div>
      </header>
      <section className="admin-content">
        <p className="kicker">{eyebrow}</p>
        <h1 className="admin-title">{title}</h1>
        {description ? <p className="home-intro">{description}</p> : null}
        {children}
      </section>
    </main>
  );
}
