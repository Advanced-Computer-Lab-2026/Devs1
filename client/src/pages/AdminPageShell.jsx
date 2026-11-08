import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import HistoryBackLink from "../components/HistoryBackLink";
import { ADMIN_ROLE } from "./courseOfferingConstants";
import "./courseOffering.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

export default function AdminPageShell({ eyebrow, title, description, actions, backTo = "/home", backLabel = "Back to overview", children }) {
  const { user } = useAuth();

  if (user?.role !== ADMIN_ROLE) {
    return (
      <main className="home-shell">
        <header className="home-header">
          <HistoryBackLink className="page-back-button" to={backTo}>
            <span aria-hidden="true">←</span>{backLabel}
          </HistoryBackLink>
          <Link className="home-brand" to="/home">
            <BrandMark />
            <span>University Schedule<br /><strong>Management System</strong></span>
          </Link>
        </header>
        <section className="admin-content">
          <p className="kicker">RESTRICTED AREA</p>
          <h1 className="admin-title">Access restricted.</h1>
          <p className="home-intro">
            You do not have permission to access this workspace.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="home-shell">
      <header className="home-header">
        <HistoryBackLink className="page-back-button" to={backTo}>
          <span aria-hidden="true">←</span>{backLabel}
        </HistoryBackLink>
        <Link className="home-brand" to="/home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
        <div className="home-header-actions">{actions}</div>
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
