import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import HistoryBackLink from "../components/HistoryBackLink";
import "./courseOffering.css";
import "./advising.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

// Page frame for any signed-in role. Pages can opt to return to the previous
// in-app route while retaining an explicit fallback destination.
export default function AppPageShell({ eyebrow, title, description, backTo, backState, preferHistory = false, actions, headerNav, wide = false, showHeading = true, className = "", children }) {
  const { user } = useAuth();
  return (
    <main className={`home-shell ${className}`.trim()} data-role={user?.role?.toLowerCase()}>
      <header className="home-header">
        <HistoryBackLink className="page-back-button" to={backTo || "/home"} state={backState} preferHistory={preferHistory}>
          <span aria-hidden="true">←</span>Back
        </HistoryBackLink>
        {headerNav}
        <Link className="home-brand" to="/home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
      </header>
      <section className={`admin-content${wide ? " is-wide" : ""}`}>
        {showHeading ? (
          <div className="workspace-heading">
            <div className="page-heading">
              <div>
                <p className="kicker">{eyebrow}</p>
                <h1 className="admin-title">{title}</h1>
              </div>
              {actions ? <div className="page-heading-actions">{actions}</div> : null}
            </div>
            {description ? <p className="page-description">{description}</p> : null}
          </div>
        ) : null}
        {children}
      </section>
    </main>
  );
}
