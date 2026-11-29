import { SkeletonRows } from "../components/ContentSkeleton";
import { useCallback, useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { deleteMyDraftGraduationPlan, getMyAdvisorGraduationPlans } from "../api/graduationPlanApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { AdvisorNavigationRow } from "../components/AdvisorNavigationIsland";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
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

function PlanTable({ headingId, columns, emptyMessage, children, loading }) {
  return (
    <div className="advisor-plans-table-wrap" role="group" aria-labelledby={headingId} tabIndex={0}>
      <table className="advisor-plans-table" aria-labelledby={headingId}>
        <thead><tr>
          {columns.map((column) => <th key={column} scope="col">{column}</th>)}
        </tr></thead>
        <tbody>
          {loading ? <SkeletonRows columns={columns.length} /> : null}
          {children}
          {emptyMessage ? <tr><td className="advisor-plans-empty-cell" colSpan={columns.length}>{emptyMessage}</td></tr> : null}
          <tr className="advisor-plans-grid-fill" aria-hidden="true">
            {columns.map((column) => <td key={column} />)}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function PlanDate({ value, emptyLabel = "Date unavailable" }) {
  const hasDate = value && Number.isFinite(new Date(value).getTime());
  return (
    <td className="advisor-plans-date" title={hasDate ? formatDateTime(value) : undefined}>
      {hasDate ? formatRelative(value) : emptyLabel}
    </td>
  );
}

function StudentTable({ students, onDelete, showEmpty, loading }) {
  return (
    <PlanTable
      loading={loading}
      headingId="advisor-drafts-heading"
      columns={["ID", "Name", "Updated", "Operations"]}
      emptyMessage={showEmpty && !students.length ? "No assigned advising students in semester 8 or above have an unsubmitted plan." : ""}
    >
      {students.map((student) => <tr key={student.id}>
        <td className="advisor-plans-id">{student.studentId}</td>
        <td><strong className="advisor-plans-name" title={student.studentName}>{student.studentName}</strong></td>
        <PlanDate value={student.draft?.updatedAt} emptyLabel={student.draft ? undefined : "No draft"} />
        <td>
          <div className="advisor-plans-row-actions">
            <Link
              className={student.draft ? "advisor-plan-action" : "advisor-plan-action is-create"}
              to={`/advising/students/${encodeURIComponent(student.studentId)}/graduation-plan`}
              aria-label={`${student.draft ? "Edit" : "Create"} draft for ${student.studentName}`}
            >
              {student.draft ? "Edit" : "Create"}
            </Link>
            {student.draft ? (
              <button
                className="advisor-plan-action is-delete action-text-button"
                type="button"
                onClick={() => onDelete({ ...student.draft, studentName: student.studentName })}
                aria-label={`Delete draft for ${student.studentName}`}
              >
                Delete
              </button>
            ) : null}
          </div>
        </td>
      </tr>)}
    </PlanTable>
  );
}

function SubmittedPlanTable({ plans, showEmpty, loading }) {
  return (
    <PlanTable
      loading={loading}
      headingId="advisor-submitted-heading"
      columns={["ID", "Name", "Submitted", "Status", "Action"]}
      emptyMessage={showEmpty && !plans.length ? "No submitted plans yet." : ""}
    >
      {plans.map((plan) => <tr key={plan.id}>
        <td className="advisor-plans-id">{plan.studentId}</td>
        <td><strong className="advisor-plans-name" title={plan.studentName}>{plan.studentName}</strong></td>
        <PlanDate value={plan.submittedAt || plan.updatedAt} />
        <td><span className={`advisor-plan-status is-${statusClass(plan.status)}`}>{statusText(plan.status)}</span></td>
        <td>
          <Link
            className="advisor-plan-view-button"
            to={`/advising/graduation-plans/${encodeURIComponent(plan.id)}`}
            state={{ fromGraduationPlans: true }}
            aria-haspopup="dialog"
            aria-label={`View submitted plan for ${plan.studentName}`}
          >
            View
          </Link>
        </td>
      </tr>)}
    </PlanTable>
  );
}

export default function AdvisorGraduationPlansPage() {
  const { pathname } = useLocation();
  const island = useAdvisorNavigation();
  const showAdvisorIsland = pathname === "/advising/graduation-plans";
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

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadPlans(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPlans]);

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setFeedback({ text: "", type: "" });
    operationToast.loading({ key: "advisor-delete-draft", title: "Deleting draft…", description: pendingDelete.studentName });
    try {
      const response = await deleteMyDraftGraduationPlan(pendingDelete.id);
      operationToast.success({ key: "advisor-delete-draft", title: "Draft plan deleted", description: response.data.message });
      setPendingDelete(null);
      await loadPlans();
    } catch (error) {
      const text = getApiErrorMessage(error, "Unable to delete the draft.");
      setFeedback({ text, type: "error", operation: true });
      operationToast.error({ key: "advisor-delete-draft", title: "Unable to delete draft", description: text });
    } finally {
      setDeleting(false);
    }
  };

  const showEmpty = !loading && feedback.type !== "error";

  return <main className={`advisor-plans-workspace${showAdvisorIsland ? " advisor-island-page advisor-island-plans-page" : ""}`}>
    <div className="advisor-plans-board">
      <h1 className={showAdvisorIsland ? "visually-hidden" : "advisor-plans-title"}>Graduation Plans</h1>
      {feedback.text && (!feedback.operation || !island?.enabled) ? <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p> : null}
      {loading ? <p className="skeleton-status" role="status">Loading your graduation plans…</p> : null}
      <div className="advisor-plans-grid" aria-busy={loading}>
        <section className="advisor-plan-block" aria-labelledby="advisor-drafts-heading">
          <header className="advisor-plan-block-heading">
            {showAdvisorIsland ? <AdvisorNavigationRow /> : <div className="advisor-plans-home-slot">
              <div className="advisor-plans-home-cutout">
                <Link className="page-back-button" to="/home"><span aria-hidden="true">←</span>Home</Link>
              </div>
            </div>}
            <h2 id="advisor-drafts-heading">Unsubmitted graduation plans</h2>
          </header>
          <div className="advisor-plan-block-body">
            <StudentTable loading={loading && !data.students.length} students={data.students} onDelete={setPendingDelete} showEmpty={showEmpty} />
          </div>
        </section>
        <section className="advisor-plan-block" aria-labelledby="advisor-submitted-heading">
          <header className="advisor-plan-block-heading">
            <h2 id="advisor-submitted-heading">Submitted graduation plans</h2>
          </header>
          <div className="advisor-plan-block-body">
            <SubmittedPlanTable loading={loading && !data.submitted.length} plans={data.submitted} showEmpty={showEmpty} />
          </div>
        </section>
      </div>
    </div>
    <ConfirmDialog
      isOpen={Boolean(pendingDelete)}
      title="Delete this graduation draft?"
      description={pendingDelete ? `Delete plan ${pendingDelete.id} for ${pendingDelete.studentName}? This cannot be undone.` : ""}
      confirmLabel="Delete draft"
      busy={deleting}
      error={island?.enabled && feedback.type === "error" ? feedback.text : ""}
      onConfirm={confirmDelete}
      onCancel={() => setPendingDelete(null)}
    />
    <Outlet />
  </main>;
}
