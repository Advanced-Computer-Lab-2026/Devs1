import { Link } from "react-router-dom";
import StudentProfileFields from "./StudentProfileFields";
import { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";
import "./advisorStudentDetails.css";

export default function AdvisorStudentInformation({ student, bachelorPanel, bachelorStatus, navigation, backTo, backState, headerAction }) {
  return <main className="advisor-plans-workspace advisor-directory-page coordinator-student-details-page coordinator-student-board-page advisor-student-board-page">
    <h1 className="visually-hidden">Student details</h1>
    <div className="advisor-plans-board">
      <div className="student-details-navigation">{navigation}</div>
      <div className="advisor-student-overview-grid">
        <CoordinatorStudentDetailsPanel title="Student info" id="advisor-student-info-heading" className="coordinator-student-info-panel"
          leading={<Link className="page-back-button" to={backTo} state={backState}><span aria-hidden="true">←</span>Back</Link>}>
          <section className="advising-student-profile" aria-label="Student profile"><StudentProfileFields student={student} /></section>
        </CoordinatorStudentDetailsPanel>
        <CoordinatorStudentDetailsPanel title="Bachelor project" id="advisor-student-bachelor-heading" className="coordinator-student-bachelor-panel advisor-student-bachelor-panel"
          headingAccessory={bachelorStatus} trailing={headerAction}>
          {bachelorPanel}
        </CoordinatorStudentDetailsPanel>
      </div>
    </div>
  </main>;
}
