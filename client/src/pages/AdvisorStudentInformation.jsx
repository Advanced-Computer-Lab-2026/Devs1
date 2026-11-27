import { Link } from "react-router-dom";
import HistoryBackLink from "../components/HistoryBackLink";
import StudentProfileFields from "./StudentProfileFields";
import { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";
import "./advisorStudentDetails.css";

function StudentPageIcon({ path, className }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export default function AdvisorStudentInformation({ student, bachelorPanel, bachelorStatus, navigation, backTo, backState, headerAction }) {
  return <main className="advisor-plans-workspace advisor-directory-page coordinator-student-details-page coordinator-student-board-page advisor-student-board-page">
    <h1 className="visually-hidden">Student details</h1>
    <div className="advisor-plans-board">
      <div className="student-details-navigation">{navigation}</div>
      <div className="coordinator-student-four-grid advisor-student-information">
        <CoordinatorStudentDetailsPanel title="Student info" id="advisor-student-info-heading" className="coordinator-student-info-panel"
          leading={<HistoryBackLink className="page-back-button" to={backTo} preferHistory><span aria-hidden="true">←</span>Back</HistoryBackLink>}>
          <section className="advising-student-profile" aria-label="Student profile"><StudentProfileFields student={student} /></section>
        </CoordinatorStudentDetailsPanel>
        <CoordinatorStudentDetailsPanel title="Bachelor project" id="advisor-student-bachelor-heading" className="coordinator-student-bachelor-panel advisor-student-bachelor-panel"
          headingAccessory={bachelorStatus} trailing={headerAction}>
          {bachelorPanel}
        </CoordinatorStudentDetailsPanel>
        <CoordinatorStudentDetailsPanel title="Student pages" id="advisor-student-pages-heading" className="coordinator-student-pages-panel advisor-student-pages-panel">
          <ul className="student-home-actions coordinator-student-page-links">
            <li><Link to={`/advising/students/${encodeURIComponent(student.studentId)}/graduation-plan`} state={backState}>
              <span className="coordinator-student-page-icon"><StudentPageIcon path="M14 5H5v16h16v-9M13 13l-1 4 4-1 7-7-3-3-7 7Z" /></span>
              <span>Graduation plan</span>
              <StudentPageIcon className="student-home-action-arrow" path="M4 12h16m-6-6 6 6-6 6" />
            </Link></li>
            <li><Link to={`/advising/students/${encodeURIComponent(student.studentId)}/draft-schedule#extra-hours-request-heading`} state={backState}>
              <span className="coordinator-student-page-icon"><StudentPageIcon path="M12 5v14m-7-7h14" /></span>
              <span>Request extra hours</span>
              <StudentPageIcon className="student-home-action-arrow" path="M4 12h16m-6-6 6 6-6 6" />
            </Link></li>
          </ul>
        </CoordinatorStudentDetailsPanel>
      </div>
    </div>
  </main>;
}
