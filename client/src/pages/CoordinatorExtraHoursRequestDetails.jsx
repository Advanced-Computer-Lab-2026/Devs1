import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { getAdvisingStudentExtraHoursRequestHistory } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";

const formatStatus = (value) => value
  ? value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())
  : "Not selected";

const formatDate = (value) => value ? new Date(value).toLocaleString("en-US", { hour12: true }) : "—";

export default function CoordinatorExtraHoursRequestDetails({ request, onClose }) {
  const [historyState, setHistoryState] = useState({ requestId: null, events: [], message: "" });

  useEffect(() => {
    if (!request?.id || !request.student?.studentId) return undefined;
    let cancelled = false;
    getAdvisingStudentExtraHoursRequestHistory(request.student.studentId)
      .then((response) => {
        if (!cancelled) {
          const current = (response.data.requests || []).find((item) => item.requestId === request.id);
          setHistoryState({ requestId: request.id, events: current?.statusHistory || [], message: "" });
        }
      })
      .catch((error) => {
        if (!cancelled) setHistoryState({
          requestId: request.id,
          events: [],
          message: getApiErrorMessage(error, "Unable to load the request history."),
        });
      });
    return () => { cancelled = true; };
  }, [request?.id, request?.student?.studentId]);

  if (!request) return null;
  const currentHistory = historyState.requestId === request.id ? historyState : null;

  return (
    <div className="extra-hours-decision-overlay" onClick={onClose}>
      <section
        className="admin-panel extra-hours-decision-dialog extra-hours-request-details-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="extra-hours-request-details-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="panel-header">
          <h2 className="panel-title" id="extra-hours-request-details-title">Extra-hours request details</h2>
          <button className="secondary-button" type="button" onClick={onClose}>Close</button>
        </div>

        <dl className="extra-hours-request-detail-grid">
          <div><dt>Student</dt><dd>{request.student?.fullName || "Student unavailable"}</dd></div>
          <div><dt>Student ID</dt><dd>{request.student?.studentId || "Unavailable"}</dd></div>
          <div><dt>Requesting Advisor</dt><dd>{request.requestingAdvisor?.fullName || "Advisor unavailable"}{request.requestingAdvisor?.email ? ` · ${request.requestingAdvisor.email}` : ""}</dd></div>
          <div><dt>Academic term</dt><dd>{request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "Unavailable"}</dd></div>
          <div><dt>Submitted</dt><dd>{formatDate(request.submittedAt)}</dd></div>
          <div><dt>Coordinator decision</dt><dd>{request.requestStatus === "WITHDRAWN" ? "Withdrawn before a decision" : formatStatus(request.decisionStatus)}</dd></div>
          <div><dt>Settlement option</dt><dd>{formatStatus(request.settlementOption)}</dd></div>
          <div><dt>Settlement status</dt><dd>{formatStatus(request.settlementStatus)}</dd></div>
          {request.decisionNote ? <div className="extra-hours-request-detail-wide"><dt>Coordinator response</dt><dd>{request.decisionNote}</dd></div> : null}
        </dl>

        <h3 className="extra-hours-request-detail-heading">Requested courses and itemized cost</h3>
        {request.requestedItems?.length ? (
          <div className="extra-hours-request-detail-table-wrap">
            <table className="group-table advising-table extra-hours-request-detail-table">
              <thead>
                <tr><th>Course</th><th>Category</th><th>Hours</th><th>Price per hour</th><th>Subtotal</th></tr>
              </thead>
              <tbody>
                {request.requestedItems.map((item, index) => (
                  <tr key={`${item.courseCode}-${index}`}>
                    <td><strong>{item.courseCode || "Course unavailable"}</strong>{item.courseName ? <span className="cell-secondary">{item.courseName}</span> : null}</td>
                    <td>{formatStatus(item.pricingCategory)}</td>
                    <td>{item.requestedHours}</td>
                    <td>EGP {(item.pricePerHour || 0).toLocaleString()}</td>
                    <td>EGP {(item.subtotal || 0).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="admin-hint">No course items are available for this request.</p>}
        <p className="extra-hours-request-detail-total">
          {request.totalRequestedHours} requested hours · Total EGP {(request.totalCost || 0).toLocaleString()}
        </p>

        <h3 className="extra-hours-request-detail-heading">Decision and settlement history</h3>
        {!currentHistory ? <ContentSkeleton variant="extra-hours-history-timeline" label="Loading request history...">
          <ol className="extra-hours-history-timeline">
            {[0, 1].map(index => <li key={index}>
              <span className="extra-hours-history-event"><SkeletonLine width="155px" /></span>
              <span><SkeletonLine width="100px" /></span>
            </li>)}
          </ol>
        </ContentSkeleton> : null}
        {currentHistory?.message ? <p className="feedback feedback-error" role="alert">{currentHistory.message}</p> : null}
        {currentHistory?.events.length ? <ol className="extra-hours-history-timeline">
          {currentHistory.events.map((event, index) => (
            <li key={`${event.type}-${event.date || "undated"}-${index}`}>
              <span className="extra-hours-history-event">
                {["COORDINATOR_DECISION", "RECORDED_DECISION"].includes(event.type)
                  ? `${event.label}: ${event.statusLabel}${event.actor || event.coordinator ? ` by ${event.actor || event.coordinator}` : ""}`
                  : `${event.label}${event.method ? ` · ${formatStatus(event.method)}` : ""}`}
              </span>
              {event.date ? <time dateTime={new Date(event.date).toISOString()}>{formatDate(event.date)}</time> : <span className="cell-muted">Date unavailable</span>}
              {event.note ? <p>{event.note}</p> : null}
            </li>
          ))}
        </ol> : null}
        {currentHistory && !currentHistory.message && currentHistory.events.length === 0
          ? <p className="admin-hint">No decision or settlement events have been recorded.</p> : null}

        <h3 className="extra-hours-request-detail-heading">Eligibility checks</h3>
        {request.eligibility ? (
          <dl className="extra-hours-request-detail-grid">
            <div><dt>Result</dt><dd>{request.eligibility.eligible ? "Eligible" : "Ineligible"}</dd></div>
            <div><dt>Academic standing</dt><dd>{request.eligibility.academicStanding || "Unavailable"}</dd></div>
            <div><dt>Probation</dt><dd>{request.eligibility.probationStudent ? "On probation" : "Not on probation"}</dd></div>
            <div><dt>Graduation</dt><dd>{request.eligibility.graduatingWithinOneYear ? "Within one year" : "More than one year away"}</dd></div>
            <div><dt>Credit hours</dt><dd>{request.eligibility.currentCreditHours} current → {request.eligibility.resultingCreditHours} resulting / {request.eligibility.maximumCreditHours} maximum</dd></div>
            <div><dt>Bachelor project</dt><dd>{request.bachelorProjectCompanion ? "Companion request" : "No"}</dd></div>
            {request.eligibility.reasons?.length ? (
              <div className="extra-hours-request-detail-wide"><dt>Eligibility notes</dt><dd>{request.eligibility.reasons.map((reason, index) => <span className="cell-secondary" key={`${reason}-${index}`}>{formatStatus(reason)}</span>)}</dd></div>
            ) : null}
          </dl>
        ) : <p className="admin-hint">Eligibility details are unavailable.</p>}
      </section>
    </div>
  );
}
