import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getAdvisingStudent } from "../api/advisingApi";
import AppPageShell from "./AppPageShell";
import { formatDateTime, formatRelative, seasonLabel } from "./advisingFormat";

const WAITING_ON_LABELS = {
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  STUDENT: "Student",
};

// Requirement 53: the advising details of a student opened from the search or
// filter results. Any Advisor may open any advising student; later sections
// (scheduling preferences, mandatory courses) build on this page.
export default function AdvisingStudentDetailPage() {
  const { studentId } = useParams();
  const location = useLocation();
  const [details, setDetails] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    getAdvisingStudent(studentId)
      .then((response) => {
        if (!cancelled) setDetails(response.data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the student's advising details."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId]);

  // Return to the list with the same search and filters it was opened from.
  const backTo = `/advising/students${location.state?.from || ""}`;
  const student = details?.student;
  const labels = details?.labels;
  const term = details?.academicTerm;

  return (
    <AppPageShell
      eyebrow={`ADVISING DETAILS · ${studentId}`}
      title={student ? `${student.fullName}.` : "Advising details."}
      backTo={backTo}
      backLabel="Advising students"
      actions={
        student ? (
          <>
            <Link className="secondary-button" to={`/advising/students/${studentId}/academic-history`}>
              Academic history
            </Link>
            <Link className="secondary-button" to={`/advising/students/${studentId}/schedule`}>
              Schedule
            </Link>
          </>
        ) : null
      }
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {loading ? <p className="admin-hint loading-indicator">Loading advising details...</p> : null}

      {student ? (
        <>
          <section className="admin-panel" aria-label="Student profile">
            <div className="detail-header summary-grid">
              <div>
                <p className="detail-label">Student ID</p>
                <p className="detail-value mono-value">{student.studentId}</p>
                <p className="detail-sub">{student.email}</p>
              </div>
              <div>
                <p className="detail-label">Major</p>
                <p className="detail-value">{student.major}</p>
                <p className="detail-sub">{student.faculty} · Semester {student.currentSemester}</p>
              </div>
              <div>
                <p className="detail-label">GPA</p>
                <p className="detail-value">{student.gpa.toFixed(2)}</p>
                <p className="detail-sub">
                  {student.academicStanding === "PROBATION" ? "On probation" : "Good standing"}
                </p>
              </div>
              <div>
                <p className="detail-label">Advisor</p>
                <p className="detail-value">
                  {student.advisor?.fullName || "Not assigned"}
                  {student.isMyStudent ? <span className="mine-badge">You</span> : null}
                </p>
                {student.advisor ? <p className="detail-sub">{student.advisor.email}</p> : null}
              </div>
              <div>
                <p className="detail-label">Last update</p>
                <p className="detail-value">
                  {student.lastUpdatedAt ? formatRelative(student.lastUpdatedAt) : "—"}
                </p>
                {student.lastUpdatedAt ? (
                  <p className="detail-sub">{formatDateTime(student.lastUpdatedAt)}</p>
                ) : null}
              </div>
            </div>
          </section>

          <section className="admin-panel" aria-labelledby="advising-heading">
            <h2 className="panel-title" id="advising-heading">
              Advising{term ? ` · ${seasonLabel(term.season)} ${term.academicYear}` : ""}
            </h2>
            <div className="advising-overview">
              <div>
                <p className="detail-label">Advising reasons</p>
                {student.advisingReasons.length > 0 ? (
                  <ul className="reason-list">
                    {student.advisingReasons.map((reason) => (
                      <li key={reason} className="reason-chip">
                        {labels.advisingReasons[reason] || reason}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="cell-muted">None recorded</p>
                )}
              </div>
              <div>
                <p className="detail-label">Schedule status</p>
                <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                  {student.workflow.label}
                </span>
              </div>
              <div>
                <p className="detail-label">Blocking step</p>
                {student.workflow.blockingStep ? (
                  <>
                    <span className="waiting-on">
                      Waiting on {WAITING_ON_LABELS[student.workflow.waitingOn] || "—"}
                    </span>
                    <span className="cell-secondary">{student.workflow.blockingStep}</span>
                  </>
                ) : (
                  <p className="cell-muted">Nothing blocking</p>
                )}
              </div>
            </div>
          </section>

          <section className="admin-panel" aria-labelledby="requests-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="requests-heading">Pending requests</h2>
              <span className="section-meta">
                {student.pendingRequests.length} pending
              </span>
            </div>
            {student.pendingRequests.length === 0 ? (
              <p className="admin-hint">This student has no pending requests.</p>
            ) : (
              <table className="group-table requests-table">
                <caption className="visually-hidden">Pending requests</caption>
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Course</th>
                    <th scope="col">Details</th>
                    <th scope="col">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {student.pendingRequests.map((request, index) => (
                    <tr key={`${request.type}-${index}`}>
                      <td>{labels.pendingRequestTypes[request.type] || request.type}</td>
                      <td>
                        {request.course ? (
                          <>
                            <span className="mono">{request.course.code}</span>
                            <span className="cell-secondary">{request.course.name}</span>
                          </>
                        ) : (
                          <span className="cell-muted">—</span>
                        )}
                      </td>
                      <td>{request.detail}</td>
                      <td className="cell-nowrap">
                        {request.submittedAt ? formatDateTime(request.submittedAt) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}
    </AppPageShell>
  );
}
