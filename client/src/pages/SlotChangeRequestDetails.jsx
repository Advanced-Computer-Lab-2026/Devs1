import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useRef, useState } from "react";
import { getSlotChangeRequestDetails, decideSlotChangeRequest, getSlotChangeErrorMessage } from "../api/slotChangeApi";
import { operationToast } from "../utils/operationToast";
import SlotChangeDecisionForm from "./SlotChangeDecisionForm";
import SlotComparison from "./SlotComparison";

const STATUS_LABELS = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected", WITHDRAWN: "Withdrawn" };
const DAY_LABEL = (day) => (day ? day.charAt(0) + day.slice(1).toLowerCase() : "");
const formatDate = (value) => (value ? new Date(value).toLocaleString("en-US", { hour12: true }) : "—");
const slotText = (slot) => (slot?.day
  ? `Group ${slot.groupNumber} · ${DAY_LABEL(slot.day)} ${formatTime(slot.startTime)}–${formatTime(slot.endTime)} · Room ${slot.room}`
  : "—");

// Requirement 46: the details of the slot-change request selected from the
// search or filter results. Requirement 48: a pending request is decided here.
export default function SlotChangeRequestDetails(props) {
  // A newly selected request must not inherit another request's form state.
  return <RequestDetails key={props.requestId} {...props} />;
}

function RequestDetails({ requestId, onClose, onDecided }) {
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [feedback, setFeedback] = useState({ text: "", type: "" });
  const [showComparison, setShowComparison] = useState(false);
  const [decided, setDecided] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSlotChangeRequestDetails(requestId)
      .then((response) => { if (!cancelled) setState({ reload, request: response.data.request, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ reload, request: null,
          message: getSlotChangeErrorMessage(error, "Unable to load the slot-change request.") });
      });
    return () => { cancelled = true; };
  }, [requestId, reload]);

  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !showComparison && !savingRef.current) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, showComparison]);

  const current = state?.reload === reload ? state : null;
  const request = current?.request || (state?.request?.id === requestId ? state.request : null);
  const close = () => { if (!savingRef.current) onClose(); };

  const handleDecision = async (body) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFeedback({ text: "", type: "" });
    try {
      const response = await decideSlotChangeRequest(requestId, body);
      const slot = response.data?.request?.approvedReplacementSlot;
      operationToast.success({
        title: body.decision === "APPROVED" ? "Slot change approved" : "Slot change rejected",
        description: `${response.data?.message || "Decision saved."}${slot ? ` New slot: ${slotText(slot)}.` : ""}`,
      });
      setShowComparison(false);
      setDecided(true);
      setReload((value) => value + 1);
      onDecided();
      onClose();
    } catch (error) {
      setFeedback({ text: getSlotChangeErrorMessage(error, "Unable to save the decision."), type: "error" });
      // Seats, the schedule or the request changed meanwhile; show the saved state.
      if ([400, 404, 409].includes(error.response?.status)) {
        setReload((value) => value + 1);
        onDecided();
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="extra-hours-decision-overlay" onClick={close}>
      <section className="admin-panel extra-hours-decision-dialog slot-change-details" role="dialog" aria-modal="true"
        aria-labelledby="slot-change-details-title" onClick={(event) => event.stopPropagation()}>
        <div className="panel-header">
          <h2 className="panel-title" id="slot-change-details-title">
            Slot-change request{request ? ` · ${request.course.code} ${request.componentType.toLowerCase()}` : ""}
          </h2>
          <button className="slot-change-details-close" type="button" aria-label="Close request details" onClick={close} disabled={saving}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {!state ? <ContentSkeleton variant="slot-change-details" label="Loading request...">
          <dl className="removal-details-grid">
            {["Status", "Submitted", "Student", "Assigned Advisor", "Course", "Component", "Current slot (at submission)", "Preference note"].map((label, index) => (
              <div key={label} className={index >= 6 ? "removal-details-wide" : undefined}>
                <dt>{label}</dt><dd><SkeletonLine width="65%" />
                  {[2, 3, 4].includes(index) && <SkeletonLine width="48%" className="skeleton-caption-line" />}
                </dd>
              </div>
            ))}
          </dl>
        </ContentSkeleton> : null}
        {current?.message ? <p className="feedback feedback-error" role="alert">{current.message}</p> : null}
        {feedback.text ? (
          <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
            {feedback.text}
          </p>
        ) : null}

        {request ? (
          <>
            <dl className="removal-details-grid">
              <div>
                <dt>Status</dt>
                <dd><span className={`status-badge slot-change-status-${request.status.toLowerCase()}`}>
                  {STATUS_LABELS[request.status] || request.status}
                </span></dd>
              </div>
              <div>
                <dt>Submitted</dt>
                <dd>{formatDate(request.submittedAt)}</dd>
              </div>
              <div>
                <dt>Student</dt>
                <dd>
                  {request.student.fullName}
                  <span className="cell-secondary">
                    <span className="mono">{request.student.studentId}</span> · {request.student.major || "No major"} · Semester {request.student.currentSemester ?? "—"}
                  </span>
                  {request.student.email ? <span className="cell-secondary">{request.student.email}</span> : null}
                </dd>
              </div>
              <div>
                <dt>Assigned Advisor</dt>
                <dd>
                  {request.assignedAdvisor ? (
                    <>{request.assignedAdvisor.fullName}<span className="cell-secondary">{request.assignedAdvisor.email}</span></>
                  ) : "No active Advisor"}
                </dd>
              </div>
              <div>
                <dt>Course</dt>
                <dd>
                  <span className="mono">{request.course.code}</span> {request.course.name}
                  {request.course.creditHours != null ? <span className="cell-secondary">{request.course.creditHours} credit hours</span> : null}
                </dd>
              </div>
              <div>
                <dt>Component</dt>
                <dd>{request.componentType.charAt(0) + request.componentType.slice(1).toLowerCase()}</dd>
              </div>
              <div className="removal-details-wide">
                <dt>Current slot (at submission)</dt>
                <dd>{slotText(request.currentSlot)}</dd>
              </div>
              <div className="removal-details-wide">
                <dt>Preference note</dt>
                <dd><p className="removal-details-text">{request.preferenceNote || "No preference note."}</p></dd>
              </div>
              {request.status === "APPROVED" && request.requestedReplacementSlot ? (
                <div className="removal-details-wide">
                  <dt>Approved replacement slot</dt>
                  <dd>{slotText(request.requestedReplacementSlot)}</dd>
                </div>
              ) : null}
              {request.decidedAt ? (
                <div className="removal-details-wide">
                  <dt>{request.status === "APPROVED" ? "Approval response" : "Rejection response"}</dt>
                  <dd>
                    <p className="removal-details-text">{request.responseNote || "No response note."}</p>
                    <span className="cell-secondary">
                      {request.decidedBy ? `${request.decidedBy.fullName} (${request.decidedBy.role === "COORDINATOR" ? "Coordinator" : "Advisor"}) · ` : ""}
                      {formatDate(request.decidedAt)}
                    </span>
                  </dd>
                </div>
              ) : null}
              {request.status === "WITHDRAWN" ? (
                <div className="removal-details-wide">
                  <dt>Withdrawal details</dt>
                  <dd>
                    <span className="cell-secondary">Withdrawn {formatDate(request.withdrawnAt)}</span>
                  </dd>
                </div>
              ) : null}
            </dl>

            {decided && request.status === "PENDING" ? (
              <p className="admin-hint loading-indicator" role="status">Refreshing request...</p>
            ) : request.status === "PENDING" ? (
              <>
                <div className="slot-change-request-actions">
                  <button type="button" className="secondary-button" onClick={() => setShowComparison(true)} aria-haspopup="dialog">
                    Compare alternatives
                  </button>
                </div>
                {showComparison ? (
                  <SlotComparison key={`${requestId}-${reload}`} requestId={requestId} onClose={() => setShowComparison(false)} />
                ) : null}
                <SlotChangeDecisionForm request={request} busy={saving} refreshKey={reload} onDecision={handleDecision} />
              </>
            ) : (
              <p className="admin-hint">This request is {STATUS_LABELS[request.status]?.toLowerCase() || request.status} and can no longer be decided.</p>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}
