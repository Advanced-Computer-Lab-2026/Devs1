import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listAdvisingStudents } from "../api/advisingApi";
import AppPageShell from "./AppPageShell";
import { formatDateTime, formatRelative, seasonLabel } from "./advisingFormat";

const WAITING_ON_LABELS = {
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  STUDENT: "Student",
};

// Requirement 50: every advising student, including those assigned to other
// Advisors, with their assigned Advisor, workflow status, blocking step and
// last update time.
export default function AdvisingStudentsPage() {
  const [students, setStudents] = useState([]);
  const [academicTerm, setAcademicTerm] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    listAdvisingStudents()
      .then((response) => {
        if (cancelled) return;
        setStudents(response.data.students);
        setAcademicTerm(response.data.academicTerm);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load advising students."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const myStudentCount = students.filter((student) => student.isMyStudent).length;
  const unassignedCount = students.filter((student) => !student.advisor).length;
  const blockedCount = students.filter((student) => student.workflow.blockingStep).length;

  return (
    <AppPageShell
      eyebrow="ADVISING"
      title="Advising students."
      description="All advising students, including those assigned to other Advisors. Workflow status is calculated from each student's schedule and pending requests for the current term."
      backTo="/home"
      backLabel="Home"
      wide
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}

      {!loading && !message ? (
        <div className="stat-row" aria-label="Summary">
          <div className="stat-tile">
            <p className="detail-label">Advising students</p>
            <p className="detail-value">{students.length}</p>
          </div>
          {myStudentCount > 0 ? (
            <div className="stat-tile">
              <p className="detail-label">Assigned to me</p>
              <p className="detail-value">{myStudentCount}</p>
            </div>
          ) : null}
          <div className="stat-tile">
            <p className="detail-label">Waiting on a step</p>
            <p className="detail-value">{blockedCount}</p>
          </div>
          <div className="stat-tile">
            <p className="detail-label">Without an advisor</p>
            <p className="detail-value">{unassignedCount}</p>
          </div>
          <div className="stat-tile">
            <p className="detail-label">Current term</p>
            <p className="detail-value">
              {academicTerm ? `${seasonLabel(academicTerm.season)} ${academicTerm.academicYear}` : "None"}
            </p>
          </div>
        </div>
      ) : null}

      {loading ? <p className="admin-hint loading-indicator">Loading advising students...</p> : null}

      {!loading && !message && students.length === 0 ? (
        <p className="admin-hint">There are no active advising students yet.</p>
      ) : null}

      {students.length > 0 ? (
        <section className="admin-panel table-panel">
          <table className="group-table advising-table">
            <caption className="visually-hidden">Advising students</caption>
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Major</th>
                <th scope="col">Assigned advisor</th>
                <th scope="col">Workflow status</th>
                <th scope="col">Blocking step</th>
                <th scope="col">Last update</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) => (
                <tr key={student.id} className={student.isMyStudent ? "is-mine" : undefined}>
                  <td>
                    <span className="cell-primary">{student.fullName}</span>
                    <span className="cell-secondary mono">{student.studentId}</span>
                    <span className="cell-secondary">{student.email}</span>
                  </td>
                  <td className="cell-nowrap">
                    <span className="cell-primary">{student.major}</span>
                    <span className="cell-secondary">Semester {student.currentSemester}</span>
                  </td>
                  <td>
                    {student.advisor ? (
                      <>
                        <span className="cell-primary">
                          {student.advisor.fullName}
                          {student.isMyStudent ? <span className="mine-badge">You</span> : null}
                        </span>
                        <span className="cell-secondary">{student.advisor.email}</span>
                      </>
                    ) : (
                      <span className="cell-muted">Not assigned</span>
                    )}
                  </td>
                  <td>
                    <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                      {student.workflow.label}
                    </span>
                  </td>
                  <td>
                    {student.workflow.blockingStep ? (
                      <>
                        <span className="waiting-on">
                          Waiting on {WAITING_ON_LABELS[student.workflow.waitingOn] || "—"}
                        </span>
                        <span className="cell-secondary">{student.workflow.blockingStep}</span>
                      </>
                    ) : (
                      <span className="cell-muted">Nothing blocking</span>
                    )}
                  </td>
                  <td className="cell-nowrap">
                    {student.lastUpdatedAt ? (
                      <time dateTime={student.lastUpdatedAt} title={formatDateTime(student.lastUpdatedAt)}>
                        <span className="cell-primary">{formatRelative(student.lastUpdatedAt)}</span>
                        <span className="cell-secondary">{formatDateTime(student.lastUpdatedAt)}</span>
                      </time>
                    ) : (
                      <span className="cell-muted">—</span>
                    )}
                  </td>
                  <td className="cell-action">
                    <Link
                      className="text-link"
                      to={`/advising/students/${student.studentId}/academic-history`}
                    >
                      Academic history <span aria-hidden="true">→</span>
                    </Link>
                    <Link
                      className="text-link"
                      to={`/advising/students/${student.studentId}/schedule`}
                    >
                      Schedule <span aria-hidden="true">→</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </AppPageShell>
  );
}
