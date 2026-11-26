import { useEffect, useRef, useState } from "react";
import ContentSkeleton from "../components/ContentSkeleton";
import { getApiErrorMessage } from "../api/authApi";
import { assignAdvisorToStudent, getCoordinatorStudent } from "../api/coordinatorApi";
import AdvisingSummary from "./AdvisingSummary";
import { Link } from "react-router-dom";
import StudentProfileFields from "./StudentProfileFields";
import StudentScheduleHistory from "./StudentScheduleHistory";
import { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";

export default function CoordinatorStudentInformation({ studentId, refreshKey, onAdvisorChanged, profileStudent, bachelorPanel, bachelorStatus, backTo, backState, navigation, headerAction }) {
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
        <div className="student-details-navigation">{navigation}</div>
        <div className="coordinator-student-four-grid coordinator-student-information">
          <CoordinatorStudentDetailsPanel title="Student info" id="coordinator-student-info-heading" className="coordinator-student-info-panel"
            leading={<Link className="page-back-button" to={backTo} state={backState}><span aria-hidden="true">←</span>Back</Link>}>
            <section className="advising-student-profile" aria-label="Student profile">
              <StudentProfileFields student={profileStudent} accountInformation={student} />
            </section>
            {!current ? <ContentSkeleton variant="details" fields={2} label="Loading student account information..." /> : null}
            {current?.error ? <div role="alert">
              <p className="coordinator-student-feedback feedback-error">{current.error}</p>
              <button className="secondary-button" type="button" onClick={() => setRetry((value) => value + 1)}>Retry student information</button>
            </div> : null}
          </CoordinatorStudentDetailsPanel>
          <StudentScheduleHistory studentId={studentId} showHeading={false} compact renderPanel={(content, exportAction) => (
            <CoordinatorStudentDetailsPanel title="Schedule history" id="coordinator-student-history-heading" className="coordinator-student-history-panel" trailing={headerAction} headingAccessory={exportAction}>
              {content}
            </CoordinatorStudentDetailsPanel>
          )} />
          <CoordinatorStudentDetailsPanel title="Bachelor project" id="coordinator-student-bachelor-heading" className="coordinator-student-bachelor-panel" headingAccessory={bachelorStatus}>
            {bachelorPanel}
          </CoordinatorStudentDetailsPanel>
          <CoordinatorStudentDetailsPanel title="Advising summary" id="coordinator-student-summary-heading" className="coordinator-student-summary-panel"
            headingAccessory={<div className="coordinator-schedule-heading-status">
              <span className="coordinator-schedule-status-label">Schedule status</span>
              <span className={`status-badge workflow-${profileStudent.workflow.status.toLowerCase()}`}>{profileStudent.workflow.label}</span>
            </div>}>
            <AdvisingSummary studentId={studentId} refreshKey={refreshKey} showHeading={false} showHistory={false} showBachelor={false} showStatus={false} compact />
            <section className="coordinator-student-advisor-assignment" aria-labelledby="coordinator-student-advisor-heading">
              <h3 className="panel-title" id="coordinator-student-advisor-heading">Advisor assignment</h3>
              {student ? <p className="detail-sub">Current advisor: {student.advisor ? <><strong>{student.advisor.fullName}</strong> · {student.advisor.email}</> : "Not assigned"}</p> : null}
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
        </div>
      </div>
    </main>
  );
}
