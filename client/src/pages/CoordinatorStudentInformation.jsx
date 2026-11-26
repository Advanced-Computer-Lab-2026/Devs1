import { useEffect, useRef, useState } from "react";
import ContentSkeleton from "../components/ContentSkeleton";
import { getApiErrorMessage } from "../api/authApi";
import { assignAdvisorToStudent, getCoordinatorStudent } from "../api/coordinatorApi";
import AdvisingSummary from "./AdvisingSummary";

const typeLabels = { ADVISING: "Advising", NORMAL: "Normal" };
const accountLabels = { ACTIVE: "Active", INACTIVE: "Inactive" };

export default function CoordinatorStudentInformation({ studentId, refreshKey, onAdvisorChanged }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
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
    <section className="admin-panel coordinator-student-information" aria-labelledby="coordinator-student-information-heading">
      <h2 className="panel-title" id="coordinator-student-information-heading">Student information and management</h2>
      {!current ? <ContentSkeleton variant="details" fields={3} label="Loading student account information..." /> : null}
      {current?.error ? <div role="alert">
        <p className="feedback feedback-error">{current.error}</p>
        <button className="secondary-button" type="button" onClick={() => setRetry((value) => value + 1)}>Retry student information</button>
      </div> : null}
      {student ? <dl className="coordinator-student-information-grid">
        <div><dt>Student type</dt><dd>{typeLabels[student.studentType] || student.studentType || "Unavailable"}</dd></div>
        <div><dt>Account status</dt><dd>{accountLabels[student.accountStatus] || student.accountStatus || "Unavailable"}</dd></div>
        <div className="coordinator-student-blocking-step"><dt>Blocking step</dt><dd>{student.workflow?.blockingStep || "Nothing blocking"}</dd></div>
      </dl> : null}
      <AdvisingSummary studentId={studentId} refreshKey={refreshKey} />
      <section className="coordinator-student-advisor-assignment" aria-labelledby="coordinator-student-advisor-heading">
        <h3 className="panel-title" id="coordinator-student-advisor-heading">Advisor assignment</h3>
        {student ? <p className="detail-sub">Current advisor: {student.advisor ? `${student.advisor.fullName} · ${student.advisor.email}` : "Not assigned"}</p> : null}
        <form onSubmit={saveAdvisor} className="coordinator-student-advisor-form">
          <label htmlFor="coordinator-student-advisor-email">Advisor GUC email
            <input id="coordinator-student-advisor-email" type="email" required maxLength={254}
              placeholder="name@guc.edu.eg" value={email} disabled={saving || !student}
              onChange={(event) => { setEmail(event.target.value); setFeedback(null); }} />
          </label>
          <button className="primary-button" type="submit" disabled={saving || !student || !email.trim()}>
            {saving ? "Saving..." : student?.advisor ? "Reassign advisor" : "Assign advisor"}
          </button>
        </form>
        {feedback ? <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.message}</p> : null}
      </section>
    </section>
  );
}
