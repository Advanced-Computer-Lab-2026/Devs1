import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { deleteMyDraftGraduationPlan, getMyAdvisorGraduationPlans } from "../api/graduationPlanApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import ConfirmDialog from "./ConfirmDialog";
import { formatDateTime, formatRelative } from "./advisingFormat";
import "./advisorGraduationPlans.css";

const statusText = (status) => ({
  SUBMITTED: "Pending",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
})[status] || status;

const statusClass = (status) => ({
  SUBMITTED: "pending",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
})[status] || "default";

function PencilIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5.5 4 4M4 20l4.4-.9L19 8.5a2.1 2.1 0 0 0-3-3L5.4 16.1 4 20Z" /></svg>;
}

function TrashIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 3v6m4-6v6" /></svg>;
}

function StudentTable({ students, onDelete }) {
  if (!students.length) return <p className="advisor-plans-empty">No advising students are available.</p>;
  return <div className="advisor-plans-table-wrap">
    <table className="advisor-plans-table">
      <thead><tr>
        <th scope="col">ID</th>
        <th scope="col">Student</th>
        <th scope="col">Updated</th>
        <th scope="col" className="advisor-plans-actions-heading">Actions</th>
      </tr></thead>
      <tbody>{students.map((student) => <tr key={student.id}>
        <td className="advisor-plans-id">{student.studentId}</td>
        <td><strong className="advisor-plans-name">{student.studentName}</strong><small>{student.major || "Advising student"}</small></td>
        <td className="advisor-plans-date" title={student.draft ? formatDateTime(student.draft.updatedAt) : "No draft saved"}>
          {student.draft ? formatRelative(student.draft.updatedAt) : "No draft"}
        </td>
        <td className="advisor-plans-row-actions">
          {student.draft ? <>
            <Link className="advisor-plan-icon-button" to={`/advising/students/${encodeURIComponent(student.studentId)}/graduation-plan`} aria-label={`Edit draft for ${student.studentName}`} title="Edit draft"><PencilIcon /></Link>
            <button className="advisor-plan-icon-button is-delete" type="button" onClick={() => onDelete({ ...student.draft, studentName: student.studentName })} aria-label={`Delete draft for ${student.studentName}`} title="Delete draft"><TrashIcon /></button>
          </> : <Link className="advisor-plan-create-button" to={`/advising/students/${encodeURIComponent(student.studentId)}/graduation-plan`}>Create</Link>}
        </td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function SubmittedPlanTable({ plans }) {
  if (!plans.length) return <p className="advisor-plans-empty">No submitted plans yet.</p>;
  return <div className="advisor-plans-table-wrap">
    <table className="advisor-plans-table advisor-submitted-plans-table">
      <thead><tr><th scope="col">ID</th><th scope="col">Student</th><th scope="col">Submitted</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{plans.map((plan) => <tr key={plan.id}>
        <td className="advisor-plans-id">{plan.displayId}</td>
        <td><strong className="advisor-plans-name">{plan.studentName}</strong><small>{plan.studentId}{plan.major ? ` · ${plan.major}` : ""}</small></td>
        <td className="advisor-plans-date" title={formatDateTime(plan.submittedAt || plan.updatedAt)}>{formatRelative(plan.submittedAt || plan.updatedAt)}</td>
        <td><span className={`advisor-plan-status is-${statusClass(plan.status)}`}>{statusText(plan.status)}</span></td>
        <td><Link className="advisor-plan-view-button" to={`/advising/graduation-plans/${encodeURIComponent(plan.id)}`}>View</Link></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function AdvisorGraduationPlansPage() {
  const [data, setData] = useState({ students: [], submitted: [] });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ text: "", type: "" });
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const response = await getMyAdvisorGraduationPlans();
      setData(response.data);
      setFeedback({ text: "", type: "" });
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to load your graduation plans."), type: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadPlans(); }, [loadPlans]);

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setFeedback({ text: "", type: "" });
    try {
      const response = await deleteMyDraftGraduationPlan(pendingDelete.id);
      setFeedback({ text: response.data.message, type: "success" });
      setPendingDelete(null);
      await loadPlans();
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to delete the draft."), type: "error" });
    } finally {
      setDeleting(false);
    }
  };

  return <div className="advisor-graduation-plans-page">
    <AppPageShell
      eyebrow="ADVISOR WORKSPACE"
      title="Graduation plans."
      backTo="/home"
      backLabel="Home"
      wide
      actions={<Link className="primary-button" to="/advising/students">Create a plan</Link>}
    >
      {feedback.text ? <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p> : null}
      {loading ? <p className="admin-hint loading-indicator">Loading your graduation plans…</p> : null}
      <div className="advisor-plans-grid" aria-busy={loading}>
        <section className="admin-panel advisor-plans-panel" aria-labelledby="advisor-drafts-heading">
          <header className="advisor-plans-panel-heading">
            <div><h2 id="advisor-drafts-heading">Unsubmitted plans</h2><p>Advising students and their draft status</p></div>
            <span className="advisor-plans-count">{data.students.length}</span>
          </header>
          <StudentTable students={data.students} onDelete={setPendingDelete} />
        </section>
        <section className="admin-panel advisor-plans-panel" aria-labelledby="advisor-submitted-heading">
          <header className="advisor-plans-panel-heading">
            <div><h2 id="advisor-submitted-heading">Submitted plans</h2><p>Plans sent for Coordinator review</p></div>
            <span className="advisor-plans-count">{data.submitted.length}</span>
          </header>
          <SubmittedPlanTable plans={data.submitted} />
        </section>
      </div>
    </AppPageShell>
    <ConfirmDialog
      isOpen={Boolean(pendingDelete)}
      title="Delete this graduation draft?"
      description={pendingDelete ? `Delete ${pendingDelete.displayId} for ${pendingDelete.studentName}? This cannot be undone.` : ""}
      confirmLabel="Delete draft"
      busy={deleting}
      onConfirm={confirmDelete}
      onCancel={() => setPendingDelete(null)}
    />
  </div>;
}
