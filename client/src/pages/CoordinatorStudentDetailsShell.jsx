import { Link } from "react-router-dom";
import "./advisorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./coordinatorGraduationPlans.css";
import "./directoryScrollbar.css";
import "./coordinatorStudentDetails.css";

export function CoordinatorStudentDetailsPanel({ title, id, leading, trailing, headingAccessory, className = "", children }) {
  return <section className={`advisor-plan-block coordinator-student-grid-panel ${className}`} aria-labelledby={id}>
    <header className="advisor-plan-block-heading coordinator-student-details-heading">
      {leading ? <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">{leading}</div></div> : null}
      <h2 id={id}>{title}</h2>
      {headingAccessory ? <div className="coordinator-student-heading-status">{headingAccessory}</div> : null}
      {trailing ? <div className="advisor-plans-home-slot coordinator-filter-slot coordinator-student-header-actions">
        <div className="advisor-plans-home-cutout coordinator-filter-cutout">{trailing}</div>
      </div> : null}
    </header>
    <div className="advisor-plan-block-body coordinator-student-grid-body directory-scrollbar">{children}</div>
  </section>;
}

export default function CoordinatorStudentDetailsShell({ backTo, backState, onBack, title = "Student details", headerAction, headingAccessory, className = "", children }) {
  return (
    <main className={`advisor-plans-workspace advisor-directory-page coordinator-student-details-page ${className}`.trim()}>
      <div className="advisor-plans-board">
        <section className="advisor-plan-block coordinator-student-details-panel" aria-labelledby="coordinator-student-details-heading">
          <header className="advisor-plan-block-heading coordinator-student-details-heading">
            <div className="advisor-plans-home-slot">
              <div className="advisor-plans-home-cutout">
                {onBack ? <button className="page-back-button" type="button" onClick={onBack}><span aria-hidden="true">←</span>Back</button>
                  : <Link className="page-back-button" to={backTo} state={backState}><span aria-hidden="true">←</span>Back</Link>}
              </div>
            </div>
            <h1 id="coordinator-student-details-heading">{title}</h1>
            {headingAccessory ? <div className="coordinator-student-heading-status coordinator-workspace-status">{headingAccessory}</div> : null}
            {headerAction ? <div className="advisor-plans-home-slot coordinator-filter-slot coordinator-student-header-actions">
              <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                {headerAction}
              </div>
            </div> : null}
          </header>
          <div className="advisor-plan-block-body coordinator-student-details-body directory-scrollbar">
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
