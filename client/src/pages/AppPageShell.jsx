import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getRoleStartPath } from "../app/roleNavigation";
import "./courseOffering.css";
import "./advising.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

// Page frame for any signed-in role. Every page gets an explicit back link so
// navigation never depends on the browser's back button.
export default function AppPageShell({ eyebrow, title, description, backTo, backLabel, backState, actions, wide = false, hideBack = false, children }) {
  const { user } = useAuth();
  const location = useLocation();
  const returnTo = user?.role === "COORDINATOR" && backTo === "/advising/students" ? "/coordinator/students?studentType=ADVISING" : backTo || "/home";
  return (
    <main className="home-shell">
      {!hideBack && !(returnTo === "/home" && location.pathname === getRoleStartPath(user?.role)) && <header className="home-header">
        <Link className="page-back-button" to={returnTo} state={backState}>
          <span aria-hidden="true">←</span>{backLabel || "Back"}
        </Link>
        <Link className="home-brand" to="/home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
      </header>}
      <section className={`admin-content${wide ? " is-wide" : ""}`}>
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
