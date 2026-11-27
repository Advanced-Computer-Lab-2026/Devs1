import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { decideMandatoryCourseRemoval, getMandatoryCourseRemovalRequest } from "../api/coordinatorApi";
import MandatoryCourseRemovalDecision from "./MandatoryCourseRemovalDecision";
import { seasonLabel } from "./advisingFormat";

const STATUS_LABELS = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };
const ATTEMPT_LABELS = { REGULAR: "Regular exam", FIRST_MAKEUP: "First makeup", SECOND_MAKEUP: "Second makeup" };
const formatDate = (value) => value ? new Date(value).toLocaleString("en-US", { hour12: true }) : "—";
const termText = (term) => term ? `${seasonLabel(term.season)} ${term.academicYear}` : "Unknown term";

// Requirement 68: the details of a removal request selected from the list.
// Requirement 69: a pending request is decided here with the existing form.
export default function MandatoryRemovalRequestDetails(props) {
  // A newly selected request must not inherit another request's in-flight
  // decision, feedback or form state.
  return <RemovalRequestDetails key={props.requestId} {...props} />;
}

function RemovalRequestDetails({ requestId, onClose, onDecided }) {
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [feedback, setFeedback] = useState({ text: "", type: "" });

  useEffect(() => {
    let cancelled = false;
    getMandatoryCourseRemovalRequest(requestId)
      .then((response) => { if (!cancelled) setState({ requestId, reload, request: response.data.request, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ requestId, reload, request: null,
          message: getApiErrorMessage(error, "Unable to load the removal request.") });
      });
    return () => { cancelled = true; };
  }, [requestId, reload]);

  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === "Escape" && !savingRef.current) onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const current = state?.requestId === requestId && state.reload === reload ? state : null;
  const request = current?.request;

  const handleDecision = async (id, status, responseNote) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFeedback({ text: "", type: "" });
    try {
      const response = await decideMandatoryCourseRemoval(id, status, responseNote);
      operationToast.success({ title: status === "APPROVED" ? "Removal approved" : "Removal rejected", description: response.data.message });
      setReload((value) => value + 1);
      onDecided();
      onClose();
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to save the removal decision."), type: "error" });
      // Another Coordinator may have decided it first; show the saved state.
      if (error.response?.status === 409) setReload((value) => value + 1);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="extra-hours-decision-overlay" onClick={() => { if (!savingRef.current) onClose(); }}>
      <section className="admin-panel extra-hours-decision-dialog removal-request-details" role="dialog" aria-modal="true"
        aria-labelledby="removal-request-details-title" onClick={(event) => event.stopPropagation()}>
        <div className="panel-header">
          <h2 className="panel-title" id="removal-request-details-title">
            Removal request{request?.course ? ` · ${request.course.code}` : ""}
          </h2>
          <button className="secondary-button removal-detail-close" type="button" aria-label="Close" title="Close"
            onClick={() => { if (!savingRef.current) onClose(); }} disabled={saving}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {!current ? <ContentSkeleton variant="removal-details" label="Loading request…">
          <div className="removal-detail-groups">
            {[["Request information", ["Student", "Course", "Requested by", "Status"]],
              ["Reason & course history", ["Reason", "Attempts at this course", "Unprocessed drafts with this course"]]].map(([title, labels]) => (
              <section className="removal-detail-group" key={title}><h3>{title}</h3>
                <dl className="removal-details-grid">{labels.map(label => <div key={label}>
                  <dt>{label}</dt><dd><SkeletonLine width="58%" /><SkeletonLine className="skeleton-caption-line" width="42%" /></dd>
                </div>)}</dl>
              </section>
            ))}
          </div>
        </ContentSkeleton> : null}
        {current?.message ? <p className="feedback feedback-error" role="alert">{current.message}</p> : null}
        {feedback.text ? (
          <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
            {feedback.text}
          </p>
        ) : null}

        {request ? (
          <>
            <div className="removal-detail-groups">
              <section className="removal-detail-group">
                <h3>Request information</h3>
                <dl className="removal-details-grid">
                  <div>
                    <dt>Student</dt>
                    <dd>
                      {request.student ? (
                        <>
                          <Link className="extra-hours-student-link" to={`/advising/students/${encodeURIComponent(request.student.studentId)}`}>
                            {request.student.fullName}
                          </Link>
                          <span className="cell-secondary">
                            {request.student.studentId} · {request.student.major || "No major"} · Semester {request.student.currentSemester ?? "—"}
                            {request.student.active ? "" : " · Inactive"}
                          </span>
                        </>
                      ) : "Student unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt>Course</dt>
                    <dd>
                      {request.course ? (
                        <>
                          <span className="mono removal-detail-course-code">{request.course.code}</span>{" "}
                          <span className="removal-detail-course-name">{request.course.name}</span>
                          <span className="cell-secondary">{request.course.creditHours} credit hours</span>
                        </>
                      ) : "Course unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt>Requested by</dt>
                    <dd>
                      {request.advisor ? (
                        <>
                          {request.advisor.fullName}
                          <span className="cell-secondary">
                            {request.advisor.email}{request.advisor.inAdvisingSystem ? "" : " · no longer in the advising system"}
                          </span>
                        </>
                      ) : "Advisor unavailable"}
                      <span className="cell-secondary">Submitted {formatDate(request.submittedAt)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>
                      <span className={`status-badge removal-status-${request.status.toLowerCase()}`}>
                        {STATUS_LABELS[request.status] || request.status}
                      </span>
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="removal-detail-group">
                <h3>Reason & course history</h3>
                <dl className="removal-details-grid">
                  <div className="removal-details-wide">
                    <dt>Reason</dt>
                    <dd>
                      <span className="removal-detail-reason-label">{request.reasonTypeLabel}</span>
                      <p className="removal-details-text removal-detail-reason-note">{request.reason}</p>
                    </dd>
                  </div>
                  <div className="removal-details-wide">
                    <dt>Attempts at this course</dt>
                    <dd>
                      {request.attempts.length === 0 ? "No recorded attempts." : (
                        <ul className="removal-attempt-list">
                          {request.attempts.map((attempt, index) => (
                            <li key={`${attempt.academicYear}-${attempt.season}-${attempt.attemptType}-${index}`}>
                              <span className="detail-list-name">{termText(attempt)} · {ATTEMPT_LABELS[attempt.attemptType] || attempt.attemptType}</span>
                              <span className="detail-list-meta">Grade {attempt.grade || "—"}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <span className="cell-secondary">
                        {request.currentlyMandatory ? "The course is currently mandatory for this student." : "The course is not currently mandatory for this student."}
                      </span>
                    </dd>
                  </div>
                  <div className="removal-details-wide">
                    <dt>Unprocessed drafts with this course</dt>
                    <dd>
                      {request.affectedDrafts.length === 0 ? "None." :
                        request.affectedDrafts.map((draft) => termText(draft.academicTerm)).join(", ")}
                      {request.status === "PENDING" && request.affectedDrafts.length > 0 ? (
                        <span className="cell-secondary">Approval removes the course from these drafts.</span>
                      ) : null}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
            {request.decision ? (
              <dl className="removal-details-grid removal-saved-decision">
                <div className="removal-details-wide">
                  <dt>Decision</dt>
                  <dd>
                    <p className="removal-details-text">{request.decision.responseNote || "No response note."}</p>
                    <span className="cell-secondary">
                      {request.decision.decidedBy ? `${request.decision.decidedBy} · ` : ""}{formatDate(request.decision.decidedAt)}
                    </span>
                  </dd>
                </div>
              </dl>
            ) : null}
            {request.status === "PENDING" ? (
              <MandatoryCourseRemovalDecision request={{ requestId: request.id, course: request.course }}
                busy={saving} onDecision={handleDecision} />
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}
