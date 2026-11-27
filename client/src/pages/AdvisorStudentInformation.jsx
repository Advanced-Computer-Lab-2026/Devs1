import { Link, useLocation, useNavigate } from "react-router-dom";
import HistoryBackLink from "../components/HistoryBackLink";
import { cloneElement, isValidElement, useState } from "react";
import { SkeletonLine } from "../components/ContentSkeleton";
import SwapGroupPicker from "./SwapGroupPicker";
import { formatDateTime, WAITING_ON_LABELS } from "./advisingFormat";
import { BachelorEligibility, CreditHourAllowance } from "./AdvisingSummary";
import StudentProfileFields from "./StudentProfileFields";
import { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";
import { operationToast } from "../utils/operationToast";
import "./advisorStudentDetails.css";

function StudentPageIcon({ path, className }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

const DETAIL_VIEWS = [{ value: "bachelor", label: "Bachelor project" }, { value: "mandatory", label: "Mandatory course candidates" }, { value: "requests", label: "Pending requests" }];

export default function AdvisorStudentInformation({ studentId, student, advisingSummary, reasonLabels, bachelorPanel, bachelorStatus, mandatoryPanel, pendingPanel, /* navigation, */ backTo, backState, headerAction }) {
  const location = useLocation();
  const navigate = useNavigate();
  const canHaveGraduationPlan = student?.studentType === "ADVISING" && Number.isFinite(Number(student.currentSemester)) && Number(student.currentSemester) >= 8;
  const [detailView, setDetailView] = useState(() => DETAIL_VIEWS.some(option => option.value === location.state?.studentDetailView) ? location.state.studentDetailView : "bachelor");
  const changeDetailView = value => {
    setDetailView(value);
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: { ...location.state, studentDetailView: value } });
  };
  const studentPageState = { ...backState, returnTo: `${location.pathname}${location.search}${location.hash}`, returnState: { ...location.state, studentDetailView: detailView }, studentName: student?.fullName, studentType: "ADVISING" };
  const infoBachelorEligibility = advisingSummary?.bachelorProject ? {
    ...advisingSummary.bachelorProject,
    reasons: (advisingSummary.bachelorProject.reasons || []).filter(reason => !reason.startsWith("English courses not completed:") && !reason.startsWith("Semester 1-6 courses not yet taken:")),
  } : null;
  return <main className="advisor-plans-workspace advisor-directory-page coordinator-student-details-page coordinator-student-board-page advisor-student-board-page">
    <h1 className="visually-hidden">Student details</h1>
    <div className="advisor-plans-board">
      {/* Temporarily hidden; restore this navbar and the navigation prop above when needed.
      <div className="student-details-navigation">{navigation}</div>
      */}
      <div className="coordinator-student-four-grid coordinator-student-information advisor-student-information">
        <CoordinatorStudentDetailsPanel title={<span className="coordinator-student-identity-heading"><span>{student?.fullName || <SkeletonLine width="180px" />}</span><small className="coordinator-student-heading-id">{studentId}</small></span>} id="advisor-student-info-heading" className="coordinator-student-info-panel"
          leading={<HistoryBackLink className="page-back-button" to={backTo} state={backState} preferHistory><span aria-hidden="true">←</span>Back</HistoryBackLink>}
          headingAccessory={<span className="coordinator-student-last-updated">Last updated {student ? <time dateTime={student.lastUpdatedAt || undefined}>{formatDateTime(student.lastUpdatedAt)}</time> : <SkeletonLine width="120px" />}</span>}>
          <section className="advising-student-profile" aria-label="Student profile" aria-busy={!student}>
            {!student && <span className="skeleton-status" role="status">Loading student information…</span>}
            <StudentProfileFields student={student} semesterBeforeMajor showIdentity={false}
              advisorField={<div><p className="detail-label">Schedule status</p>{student ? <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>{student.workflow.label}</span> : <SkeletonLine width="90px" className="status-badge" />}</div>}
              lastUpdateField={<div><p className="detail-label">Bachelor project</p>{!student ? <SkeletonLine width="90px" className="status-badge" /> : infoBachelorEligibility ? <BachelorEligibility bachelorProject={infoBachelorEligibility} /> : <p className="cell-muted">Unavailable</p>}</div>}
              studentTypeField={<div><p className="detail-label">Blocking step</p>{!student ? <SkeletonLine width="65%" /> : student.workflow.blockingStep ? <><span className="waiting-on">Waiting on {WAITING_ON_LABELS[student.workflow.waitingOn] || "—"}</span><p className="detail-sub advising-summary-blocking-step">{student.workflow.blockingStep}</p></> : <p className="cell-muted">Nothing blocking</p>}</div>}>
              {({ advisor }) => <>
                <div><p className="detail-label">Advising reasons</p>{!student ? <SkeletonLine width="70%" /> : student.advisingReasons.length ? <p className="advisor-advising-reasons">{student.advisingReasons.map(reason => reasonLabels?.[reason] || reason).join("; ")}</p> : <p className="cell-muted">None recorded</p>}</div>
                <div><p className="detail-label">Credit-hour allowance</p>{!student ? <><p className="detail-value"><SkeletonLine width="42%" /></p><p className="detail-sub"><SkeletonLine width="65%" /></p></> : advisingSummary?.creditHourAllowance ? <CreditHourAllowance allowance={advisingSummary.creditHourAllowance} /> : <p className="cell-muted">Unavailable</p>}</div>
                {advisor}
              </>}
            </StudentProfileFields>
          </section>
        </CoordinatorStudentDetailsPanel>
        <CoordinatorStudentDetailsPanel title={DETAIL_VIEWS.find(option => option.value === detailView).label} id="advisor-student-bachelor-heading"
          className={`coordinator-student-history-panel coordinator-student-switchable-panel advisor-student-details-panel${detailView === "bachelor" ? " coordinator-student-bachelor-panel advisor-student-bachelor-panel" : ""}`}
          headingAccessory={detailView === "bachelor" ? bachelorStatus : null}
          trailing={<div className="coordinator-detail-selector"><SwapGroupPicker options={DETAIL_VIEWS} value={detailView} onChange={changeDetailView} label="Student detail view" listLabel="Student detail views" /></div>}>
          <div className="coordinator-detail-view coordinator-detail-bachelor" hidden={detailView !== "bachelor"}>{bachelorPanel}</div>
          <div className="coordinator-detail-view coordinator-detail-records" role="region" aria-label="Mandatory course candidate records" tabIndex={0} hidden={detailView !== "mandatory"}>{mandatoryPanel}</div>
          <div className="coordinator-detail-view coordinator-detail-records" role="region" aria-label="Pending request records" tabIndex={0} hidden={detailView !== "requests"}>{pendingPanel}</div>
        </CoordinatorStudentDetailsPanel>
        <CoordinatorStudentDetailsPanel title="Other student pages" id="advisor-student-pages-heading" className="coordinator-student-pages-panel advisor-student-pages-panel">
          <ul className="student-home-actions coordinator-student-page-links">
            {[
              ["Academic history", "academic-history", "M5 3h10l4 4v14H5V3Zm10 0v5h4M8 12h8m-8 4h8"],
              ["Extra hours history", "extra-hours-requests/history", "M4 7V3m0 4h4m-3-1a9 9 0 1 1-2 7m9-6v5l3 2"],
              ["View schedule", "schedule", "M4 5h16v16H4V5Zm4-2v4m8-4v4M4 10h16m-12 4h2m4 0h2"],
            ].map(([label, path, icon]) => <li key={path}><Link to={`/advising/students/${encodeURIComponent(studentId)}/${path}`} state={studentPageState}>
              <span className="coordinator-student-page-icon"><StudentPageIcon path={icon} /></span><span>{label}</span><StudentPageIcon className="student-home-action-arrow" path="M4 12h16m-6-6 6 6-6 6" />
            </Link></li>)}
            {isValidElement(headerAction) ? <li>{cloneElement(headerAction, { className: "advisor-student-manage-link", state: studentPageState }, <>
              <span className="coordinator-student-page-icon"><StudentPageIcon path="M4 5h16v16H4V5Zm4-2v4m8-4v4M4 10h16m-12 4h2m4 0h2" /></span>
              <span>Manage schedule</span><StudentPageIcon className="student-home-action-arrow" path="M4 12h16m-6-6 6 6-6 6" />
            </>)}</li> : null}
            <li><Link to={`/advising/students/${encodeURIComponent(studentId)}/graduation-plan`} state={studentPageState}
              aria-disabled={!canHaveGraduationPlan || undefined}
              onClick={event => {
                if (canHaveGraduationPlan) return;
                event.preventDefault();
                if (!student) return;
                operationToast.error({
                  key: `graduation-plan-eligibility-${studentId}`,
                  title: "Graduation plan unavailable",
                  description: "Graduation plans can only be created for advising students in semester 8 or later.",
                });
              }}>
              <span className="coordinator-student-page-icon"><StudentPageIcon path="M14 5H5v16h16v-9M13 13l-1 4 4-1 7-7-3-3-7 7Z" /></span>
              <span>Graduation plan</span>
              <StudentPageIcon className="student-home-action-arrow" path="M4 12h16m-6-6 6 6-6 6" />
            </Link></li>
            <li><Link to={`/advising/students/${encodeURIComponent(studentId)}/draft-schedule#extra-hours-request-heading`} state={studentPageState}>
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
