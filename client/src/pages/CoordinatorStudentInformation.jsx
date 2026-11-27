import { useEffect, useRef, useState } from "react";
import { SkeletonLine } from "../components/ContentSkeleton";
import { getApiErrorMessage } from "../api/authApi";
import { assignAdvisorToStudent, getCoordinatorStudent } from "../api/coordinatorApi";
import AdvisingSummary from "./AdvisingSummary";
import { Link } from "react-router-dom";
import StudentProfileFields from "./StudentProfileFields";
import { formatDateTime } from "./advisingFormat";
import StudentScheduleHistory from "./StudentScheduleHistory";
import SwapGroupPicker from "./SwapGroupPicker";
import "./swapWorkspace.css";
import "./advisingStudentHome.css";
import { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";

const DETAIL_VIEWS = [
  { value: "history", label: "Schedule history" },
  { value: "bachelor", label: "Bachelor project" },
  { value: "mandatory", label: "Mandatory course candidates" },
  { value: "requests", label: "Pending requests" },
];

const STUDENT_PAGES = [
  ["Academic history", "academic-history", "M5 3h10l4 4v14H5V3Zm10 0v5h4M8 12h8m-8 4h8"],
  ["Extra hours history", "extra-hours-requests/history", "M4 7V3m0 4h4m-3-1a9 9 0 1 1-2 7m9-6v5l3 2"],
  ["Edit schedule draft", "draft-schedule", "M14 5H5v16h16v-9M13 13l-1 4 4-1 7-7-3-3-7 7Z"],
  ["View current schedule", "schedule", "M4 5h16v16H4V5Zm4-2v4m8-4v4M4 10h16m-12 4h2m4 0h2m-8 4h2m4 0h2"],
];

function StudentPageIcon({ path, className }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export default function CoordinatorStudentInformation({ studentId, refreshKey, onAdvisorChanged, profileStudent, bachelorPanel, bachelorStatus, mandatoryPanel, pendingPanel, backTo, backState, /* navigation */ }) {
  const [detailView, setDetailView] = useState("history");
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const emailRef = useRef(null);
  const savingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (!refreshKey) return;
    getCoordinatorStudent(studentId)
      .then(({ data }) => { if (!cancelled) setState({ retry, refreshKey, student: data }); })
      .catch((error) => { if (!cancelled) setState({ retry, refreshKey, error: getApiErrorMessage(error, "Unable to load student account information.") }); });
    return () => { cancelled = true; };
  }, [studentId, retry, refreshKey]);

  const current = state?.retry === retry && state.refreshKey === refreshKey ? state : null;
  const student = current?.student;
  const saveAdvisor = async (event) => {
    event.preventDefault();
    if (!student || savingRef.current) return;
    const field = emailRef.current;
    if (!email.trim() || !field.checkValidity()) {
      setEmailInvalid(true);
      field.focus();
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        field.getAnimations().forEach((animation) => animation.cancel());
        field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
          { duration: 360, easing: "ease-in-out" });
      }
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      const { data } = await assignAdvisorToStudent(studentId, email.trim());
      setState((previous) => ({ ...previous, student: { ...previous.student, advisor: data.advisor } }));
      onAdvisorChanged(data.advisor);
      setEmail("");
      setFeedback({ type: "success", message: `${data.advisor.fullName} is assigned to ${student.fullName}.` });
    } catch (error) {
      setFeedback({ type: "error", message: getApiErrorMessage(error, "Unable to assign the advisor.") });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <main className="advisor-plans-workspace advisor-directory-page coordinator-student-details-page coordinator-student-board-page">
      <h1 className="visually-hidden">Student details</h1>
      <div className="advisor-plans-board">
        {/* Temporarily hidden; restore this navbar and the navigation prop above when needed.
        <div className="student-details-navigation">{navigation}</div>
        */}
        <div className="coordinator-student-four-grid coordinator-student-information">
          <CoordinatorStudentDetailsPanel title={<span className="coordinator-student-identity-heading">
            <span>{profileStudent?.fullName || student?.fullName || <SkeletonLine width="180px" />}</span>
            <small className="coordinator-student-heading-id">{profileStudent?.studentId || student?.studentId || studentId}</small>
          </span>} id="coordinator-student-info-heading" className="coordinator-student-info-panel"
            leading={<Link className="page-back-button" to={backTo} state={backState}><span aria-hidden="true">←</span>Back</Link>}
            headingAccessory={<span className="coordinator-student-last-updated">
              Last updated {profileStudent ? <time dateTime={profileStudent.lastUpdatedAt || undefined}>{formatDateTime(profileStudent.lastUpdatedAt)}</time> : <SkeletonLine width="120px" />}
            </span>}>
            <section className="advising-student-profile" aria-label="Student profile" aria-busy={!profileStudent || !current}>
              {(!profileStudent || !current) && <span className="skeleton-status" role="status">Loading student information…</span>}
              <AdvisingSummary studentId={studentId} refreshKey={refreshKey} showHeading={false} showHistory={false} showStatus={false} showBlockingStep showProbationExplanation={false} compact
                renderContent={({ fields, bachelorField, blockingStepField }) => <StudentProfileFields student={profileStudent} accountInformation={student} loadingAccount={!current} semesterBeforeMajor showIdentity={false} studentTypeField={blockingStepField}
                  lastUpdateField={bachelorField} advisorField={<div>
                  <p className="detail-label">Schedule status</p>
                  {profileStudent ? <span className={`status-badge workflow-${profileStudent.workflow.status.toLowerCase()}`}>{profileStudent.workflow.label}</span>
                    : <SkeletonLine width="90px" className="status-badge" />}
                  </div>}>
                  {({ advisor, studentType }) => <>
                    {studentType}
                    <div className="coordinator-student-advising-fields">{fields(advisor)}</div>
                  </>}
                </StudentProfileFields>} />
            </section>
            {current?.error ? <div role="alert">
              <p className="coordinator-student-feedback feedback-error">{current.error}</p>
              <button className="secondary-button" type="button" onClick={() => setRetry((value) => value + 1)}>Retry student information</button>
            </div> : null}
            <section className="coordinator-student-advisor-assignment" aria-labelledby="coordinator-student-advisor-heading">
              <h3 className="panel-title" id="coordinator-student-advisor-heading">Advisor assignment</h3>
              {student ? <p className="detail-sub">Current advisor: {student.advisor ? <><strong>{student.advisor.fullName}</strong> · {student.advisor.email}</> : "Not assigned"}</p>
                : !current ? <p className="detail-sub"><SkeletonLine width="220px" /></p> : null}
              <form onSubmit={saveAdvisor} className="coordinator-student-advisor-form" noValidate>
                <label htmlFor="coordinator-student-advisor-email">Advisor GUC email
                  <input id="coordinator-student-advisor-email" ref={emailRef} type="email" required maxLength={254}
                    aria-invalid={emailInvalid || undefined} aria-describedby={emailInvalid ? "coordinator-student-advisor-error" : undefined}
                    placeholder="name@guc.edu.eg" value={email} disabled={saving || !student}
                    onChange={(event) => { setEmail(event.target.value); setFeedback(null); setEmailInvalid(false); }} />
                </label>
                {emailInvalid ? <span className="visually-hidden" id="coordinator-student-advisor-error">Enter a valid advisor GUC email.</span> : null}
                <button className="primary-button" type="submit" disabled={saving || !student} aria-disabled={saving || !student || !email.trim()}>
                  {saving ? "Saving..." : student?.advisor ? "Reassign advisor" : "Assign advisor"}
                </button>
              </form>
              {feedback ? <p className={`coordinator-student-feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.message}</p> : null}
            </section>
          </CoordinatorStudentDetailsPanel>
          <StudentScheduleHistory studentId={studentId} showHeading={false} compact renderPanel={(content, exportAction) => (
            <CoordinatorStudentDetailsPanel title={DETAIL_VIEWS.find(option => option.value === detailView).label} id="coordinator-student-history-heading"
              className={`coordinator-student-history-panel coordinator-student-switchable-panel${detailView === "bachelor" ? " coordinator-student-bachelor-panel" : ""}`}
              headingAccessory={detailView === "history" ? exportAction : detailView === "bachelor" ? bachelorStatus : null}
              trailing={<div className="coordinator-detail-selector">
                <SwapGroupPicker options={DETAIL_VIEWS} value={detailView} onChange={setDetailView} label="Student detail view" listLabel="Student detail views" />
              </div>}>
              <div className="coordinator-detail-view" hidden={detailView !== "history"}>
                {content}
              </div>
              <div className="coordinator-detail-view coordinator-detail-bachelor" hidden={detailView !== "bachelor"}>
                {bachelorPanel}
              </div>
              <div className="coordinator-detail-view coordinator-detail-records" role="region" aria-label="Mandatory course candidate records" tabIndex={0} hidden={detailView !== "mandatory"}>{mandatoryPanel}</div>
              <div className="coordinator-detail-view coordinator-detail-records" role="region" aria-label="Pending request records" tabIndex={0} hidden={detailView !== "requests"}>{pendingPanel}</div>
            </CoordinatorStudentDetailsPanel>
          )} />
          <CoordinatorStudentDetailsPanel title="Other student pages" id="coordinator-student-pages-heading" className="coordinator-student-pages-panel">
            <ul className="student-home-actions coordinator-student-page-links">
              {STUDENT_PAGES.map(([label, page, icon]) => (
                <li key={page}>
                  <Link to={`/${page === "draft-schedule" || page === "schedule" ? "coordinator" : "advising"}/students/${encodeURIComponent(studentId)}/${page}`}
                    state={{ ...backState, returnTo: `/advising/students/${encodeURIComponent(studentId)}`, studentType: "ADVISING", studentName: profileStudent?.fullName }}>
                    <span className="coordinator-student-page-icon"><StudentPageIcon path={icon} /></span>
                    <span>{label}</span>
                    <StudentPageIcon className="student-home-action-arrow" path="M4 12h16m-6-6 6 6-6 6" />
                  </Link>
                </li>
              ))}
            </ul>
          </CoordinatorStudentDetailsPanel>
        </div>
      </div>
    </main>
  );
}
