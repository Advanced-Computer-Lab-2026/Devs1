import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getPendingWorkDashboard } from "../api/coordinatorApi";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";

const GROUPINGS = [
  { key: "studentType", label: "Student type" },
  { key: "requestType", label: "Request type" },
  { key: "advisor", label: "Advisor" },
];
const WAITING_ON = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", STUDENT: "Student" };
const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

const studentLink = (student) => (student.studentType === "ADVISING"
  ? `/advising/students/${encodeURIComponent(student.studentId)}`
  : `/coordinator/students/${encodeURIComponent(student.studentId)}/schedule`);

function StudentCell({ student }) {
  return (
    <>
      <Link className="cell-primary text-link" to={studentLink(student)}>{student.fullName}</Link>
      <span className="cell-secondary mono">{student.studentId}</span>
    </>
  );
}

function StatusCell({ workflow }) {
  return (
    <>
      <span className="cell-primary">{workflow.label}</span>
      <span className="cell-secondary">{workflow.blockingStep || "Nothing blocking"}</span>
    </>
  );
}

function StudentTable({ students, showAdvisor }) {
  if (!students.length) return <p className="admin-hint">No students in this group.</p>;
  return (
    <div className="coordinator-table-scroll">
      <table className="group-table advising-table coordinator-table pending-work-table">
        <thead>
          <tr>
            <th>Student</th>
            <th>Type</th>
            {showAdvisor ? <th>Advisor</th> : null}
            <th>Workflow status and blocking step</th>
            <th>Requests awaiting action</th>
            <th>Last update</th>
          </tr>
        </thead>
        <tbody>
          {students.map((student) => (
            <tr key={student.id}>
              <td><StudentCell student={student} /></td>
              <td>{student.studentType === "ADVISING" ? "Advising" : "Normal"}</td>
              {showAdvisor ? (
                <td>{student.advisor ? student.advisor.fullName : <span className="cell-muted">{student.studentType === "ADVISING" ? "Not assigned" : "—"}</span>}</td>
              ) : null}
              <td><StatusCell workflow={student.workflow} /></td>
              <td>
                {student.requestsAwaitingAction.length ? (
                  <ul className="pending-work-requests">
                    {student.requestsAwaitingAction.map((item) => (
                      <li key={item.type}>
                        {item.label} × {item.count}
                        <span className="cell-secondary">Waiting on {WAITING_ON[item.waitingOn] || item.waitingOn}</span>
                      </li>
                    ))}
                  </ul>
                ) : <span className="cell-muted">None</span>}
              </td>
              <td className="cell-nowrap">{formatDate(student.lastUpdatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupSummary({ group }) {
  return (
    <p className="admin-hint">
      {group.studentCount} student{group.studentCount === 1 ? "" : "s"} · {group.withPendingWork} with pending work ·{" "}
      {group.requestsAwaitingAction} request{group.requestsAwaitingAction === 1 ? "" : "s"} awaiting action
      {Object.keys(group.statusCounts).length ? (
        <span className="pending-work-status-counts">
          {Object.entries(group.statusCounts).map(([label, count]) => (
            <span key={label} className="pending-work-chip">{label}: {count}</span>
          ))}
        </span>
      ) : null}
    </p>
  );
}

// Requirement 122: every student's derived workflow status, blocking step and
// requests awaiting action, grouped by student type, request type or Advisor.
// Read-only: statuses come from recorded actions and cannot be edited here.
export default function PendingWorkDashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const groupBy = GROUPINGS.some((item) => item.key === searchParams.get("groupBy")) ? searchParams.get("groupBy") : "studentType";
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getPendingWorkDashboard()
      .then((response) => { if (!cancelled) setState({ reload, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ reload, data: null,
          message: getApiErrorMessage(error, "Unable to load the pending-work dashboard.") });
      });
    return () => { cancelled = true; };
  }, [reload]);

  const data = state?.data;
  const loading = !state || state.reload !== reload;
  const studentById = useMemo(() => new Map((data?.students || []).map((student) => [student.id, student])), [data]);
  const membersOf = (group) => group.studentIds.map((id) => studentById.get(id)).filter(Boolean);
  const setGroupBy = (key) => {
    const next = new URLSearchParams(searchParams);
    next.set("groupBy", key);
    setSearchParams(next, { replace: true });
  };

  return (
    <AppPageShell
      eyebrow="COORDINATOR"
      title="Pending work."
      description="Every student's workflow status, blocking step and requests awaiting action. Statuses are derived from recorded actions and cannot be edited here."
      backTo="/home"
      backLabel="Back to overview"
      actions={(
        <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)} disabled={loading}>
          {loading && data ? "Refreshing..." : "Refresh"}
        </button>
      )}
    >
      {!state ? <p className="admin-hint loading-indicator" role="status">Loading pending work...</p> : null}
      {state && !data ? (
        <div className="admin-panel">
          <p className="feedback feedback-error" role="alert">{state.message}</p>
          <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)}>Retry</button>
        </div>
      ) : null}

      {data ? (
        <>
          <section className="pending-work-summary" aria-label="Pending work summary">
            <div className="admin-panel"><span className="detail-label">Students</span><strong>{data.summary.studentCount}</strong></div>
            <div className="admin-panel"><span className="detail-label">With pending work</span><strong>{data.summary.withPendingWork}</strong></div>
            <div className="admin-panel"><span className="detail-label">Requests awaiting action</span><strong>{data.summary.requestsAwaitingAction}</strong></div>
            {Object.entries(WAITING_ON).map(([key, label]) => (
              <div className="admin-panel" key={key}>
                <span className="detail-label">Waiting on {label}</span><strong>{data.summary.waitingOn[key] || 0}</strong>
              </div>
            ))}
          </section>
          <p className="admin-hint">
            {data.academicTerm ? `${data.academicTerm.season} ${data.academicTerm.academicYear} · ` : ""}Updated {formatDate(data.generatedAt)}
          </p>

          <div className="pending-work-groupings" role="group" aria-label="Group by">
            <span className="detail-label">Group by</span>
            {GROUPINGS.map((item) => (
              <button key={item.key} type="button" aria-pressed={groupBy === item.key}
                className={groupBy === item.key ? "primary-button" : "secondary-button"} onClick={() => setGroupBy(item.key)}>
                {item.label}
              </button>
            ))}
          </div>

          {groupBy === "studentType" ? data.groups.byStudentType.map((group) => (
            <section key={group.key} className="admin-panel table-panel coordinator-table-panel" aria-label={group.label}>
              <h2 className="panel-title">{group.label}</h2>
              <GroupSummary group={group} />
              <StudentTable students={membersOf(group)} showAdvisor={group.key === "ADVISING"} />
            </section>
          )) : null}

          {groupBy === "advisor" ? (
            <>
              <p className="admin-hint">Advisors are assigned to advising students only.</p>
              {!data.groups.byAdvisor.length ? <p className="admin-hint">There are no advising students.</p> : null}
              {data.groups.byAdvisor.map((group) => (
                <section key={group.key} className="admin-panel table-panel coordinator-table-panel" aria-label={group.label}>
                  <h2 className="panel-title">{group.label}</h2>
                  {group.advisor ? <p className="cell-secondary">{group.advisor.email}</p> : null}
                  <GroupSummary group={group} />
                  <StudentTable students={membersOf(group)} showAdvisor={false} />
                </section>
              ))}
            </>
          ) : null}

          {groupBy === "requestType" ? data.groups.byRequestType.map((group) => (
            <section key={group.key} className="admin-panel table-panel coordinator-table-panel" aria-label={group.label}>
              <h2 className="panel-title">{group.label}</h2>
              <p className="admin-hint">
                {group.count} request{group.count === 1 ? "" : "s"} ·{" "}
                {group.awaitingAction ? `waiting on ${WAITING_ON[group.waitingOn] || group.waitingOn}` : "completed, no action needed"}
              </p>
              {group.requests.length ? (
                <div className="coordinator-table-scroll">
                  <table className="group-table advising-table coordinator-table pending-work-table">
                    <thead>
                      <tr><th>Student</th><th>Request</th><th>{group.awaitingAction ? "Submitted" : "Completed"}</th><th>Workflow status and blocking step</th></tr>
                    </thead>
                    <tbody>
                      {group.requests.map((item) => {
                        const student = studentById.get(item.studentRowId);
                        return (
                          <tr key={item.id}>
                            <td>{student ? <StudentCell student={student} /> : "—"}</td>
                            <td>{item.detail}</td>
                            <td className="cell-nowrap">{formatDate(item.date)}</td>
                            <td>{student ? <StatusCell workflow={student.workflow} /> : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : <p className="admin-hint">None.</p>}
            </section>
          )) : null}
        </>
      ) : null}
    </AppPageShell>
  );
}
