import { Link } from "react-router-dom";
import "./advisorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./directoryScrollbar.css";
import "./coordinatorStudentDetails.css";

export default function CoordinatorStudentDetailsShell({ backTo, children }) {
  return (
    <main className="advisor-plans-workspace advisor-directory-page coordinator-student-details-page">
      <div className="advisor-plans-board">
        <section className="advisor-plan-block coordinator-student-details-panel" aria-labelledby="coordinator-student-details-heading">
          <header className="advisor-plan-block-heading coordinator-student-details-heading">
            <div className="advisor-plans-home-slot">
              <div className="advisor-plans-home-cutout">
                <Link className="page-back-button" to={backTo}><span aria-hidden="true">←</span>Back</Link>
              </div>
            </div>
            <h1 id="coordinator-student-details-heading">Student details</h1>
          </header>
          <div className="advisor-plan-block-body coordinator-student-details-body directory-scrollbar">
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
