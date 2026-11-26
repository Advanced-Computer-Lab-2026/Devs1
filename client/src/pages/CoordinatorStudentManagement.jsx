import { useEffect, useRef, useState } from "react";
import { assignAdvisorToStudent, getCoordinatorStudent } from "../api/coordinatorApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import ContentSkeleton from "../components/ContentSkeleton";

export default function CoordinatorStudentManagement({ studentId, onAdvisorChanged }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const mutationRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    getCoordinatorStudent(studentId).then(({ data }) => {
      if (!cancelled) setState({ data });
    }).catch((failure) => {
      if (!cancelled) setState({ error: getApiErrorMessage(failure, "Unable to load account details.") });
    });
    return () => { cancelled = true; };
  }, [studentId, retry]);

  const assignAdvisor = async (event) => {
    event.preventDefault();
    if (mutationRef.current) return;
    mutationRef.current = true;
    setSaving(true);
    setError("");
    try {
      const { data } = await assignAdvisorToStudent(studentId, email);
      setState((current) => ({ data: { ...current.data, advisor: data.advisor } }));
      onAdvisorChanged(data.advisor);
      setEmail("");
      operationToast.success({ title: "Advisor assigned", description: `${data.advisor.fullName} (${data.advisor.email}) is assigned to ${state.data.fullName}.` });
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Unable to assign the advisor."));
    } finally {
      mutationRef.current = false;
      setSaving(false);
    }
  };

  return <section className="admin-panel" aria-labelledby="coordinator-management-heading">
    <h2 className="panel-title" id="coordinator-management-heading">Student management</h2>
    {!state ? <ContentSkeleton variant="details" fields={3} label="Loading student management details..." /> : state.error ? <>
      <p role="alert">{state.error}</p>
      <button type="button" className="secondary-button" onClick={() => { setState(null); setRetry((value) => value + 1); }}>Retry</button>
    </> : <>
      <div className="advising-overview">
        <div><p className="detail-label">Student type</p><p className="detail-value">{state.data.studentType}</p></div>
        <div><p className="detail-label">Account status</p><p className="detail-value">{state.data.accountStatus === "ACTIVE" ? "Active" : "Inactive"}</p></div>
        <div><p className="detail-label">Assigned advisor</p><p className="detail-value">{state.data.advisor?.fullName || "Not assigned"}</p><p className="detail-sub">{state.data.advisor?.email}</p></div>
      </div>
      <form className="advisor-lookup-form" onSubmit={assignAdvisor}>
        <label>Advisor GUC email<input type="email" required value={email} disabled={saving} placeholder="name@guc.edu.eg" onChange={(event) => { setEmail(event.target.value); setError(""); }} /></label>
        <button type="submit" className="secondary-button action-text-button" disabled={saving || !email.trim()}>{saving ? "Saving..." : state.data.advisor ? "Reassign advisor" : "Assign advisor"}</button>
      </form>
      {error && <p className="feedback feedback-error" role="alert">{error}</p>}
    </>}
  </section>;
}
