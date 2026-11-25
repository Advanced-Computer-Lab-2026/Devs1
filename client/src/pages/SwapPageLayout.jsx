import { Link } from "react-router-dom";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./directoryScrollbar.css";
import "./scheduleWorkspace.css";
import "./swapWorkspace.css";

export default function SwapPageLayout({ title, description, actions, standalonePanels = false, className = "", children }) {
  return (
    <main className={`advisor-plans-workspace advisor-directory-page schedule-student-dashboard schedule-workspace swap-workspace${standalonePanels ? " is-panel-layout" : ""} ${className}`}>
      <div className="advisor-plans-board">
        <section className="advisor-plan-block swap-workspace-panel" aria-labelledby={standalonePanels ? undefined : "swap-page-heading"} aria-label={standalonePanels ? "Schedule swap" : undefined}>
          {!standalonePanels && <header className="advisor-plan-block-heading">
            <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">
              <Link className="page-back-button" to="/my/schedule"><span aria-hidden="true">←</span>My schedule</Link>
            </div></div>
            <div className="swap-page-heading">
              <h1 id="swap-page-heading">{title}</h1>
              {description && <p>{description}</p>}
            </div>
            {actions && <div className="advisor-plans-home-slot coordinator-filter-slot swap-header-actions">
              <div className="advisor-plans-home-cutout coordinator-filter-cutout">{actions}</div>
            </div>}
          </header>}
          <div className="advisor-plan-block-body swap-page-content directory-scrollbar">{children}</div>
        </section>
      </div>
    </main>
  );
}
