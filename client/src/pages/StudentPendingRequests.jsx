import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatDateTime } from "./advisingFormat";
import MandatoryCourseRemovalDecision from "./MandatoryCourseRemovalDecision";

const TYPE_LABELS = { MANDATORY_REMOVAL: "Mandatory-course removal", SLOT_CHANGE: "Slot change", EXTRA_HOURS: "Extra hours" };
const requestKey = (request, index) => request.requestId || `${request.type}-${index}`;

function PendingRequestModal({ request, label, open, onClose, busy, disabled, feedback, onDecision, canDecide }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
      else document.querySelector('[aria-label="Pending request records"]')?.focus();
    };
  }, [open]);

  return createPortal(<dialog ref={dialogRef} className="coordinator-history-dialog student-pending-request-dialog directory-scrollbar" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    <header className="coordinator-history-dialog-heading">
      <div><h2 id={titleId}>{label}</h2><p className="student-pending-request-subtitle">{request.course ? `${request.course.code} · ${request.course.name}` : "Student request"}</p></div>
      <button type="button" className="page-back-button" aria-label="Close pending request details" onClick={onClose}>✕</button>
    </header>
    <dl className="coordinator-history-detail-grid">
      <div><dt>Submitted</dt><dd>{request.submittedAt ? formatDateTime(request.submittedAt) : "—"}</dd></div>
      <div><dt>Status</dt><dd><span className="status-badge student-pending-status">Pending</span></dd></div>
      <div className="coordinator-history-detail-reason"><dt>Details</dt><dd>{request.detail || "No additional details provided."}</dd></div>
    </dl>
    {feedback?.text && open ? <p className={`coordinator-student-feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p> : null}
    {canDecide && request.type === "MANDATORY_REMOVAL" && request.requestId ? <section className="student-pending-request-decision" aria-label="Request decision">
      <h3>Respond to request</h3>
      <MandatoryCourseRemovalDecision request={request} busy={busy} disabled={disabled} onDecision={onDecision} validateOnSubmit />
    </section> : null}
  </dialog>, document.body);
}

export default function StudentPendingRequests({ requests, labels, busy, disabled, feedback, onDecision, canDecide = true }) {
  const [selectedKey, setSelectedKey] = useState(null);
  const labelFor = request => labels?.[request.type] || TYPE_LABELS[request.type] || request.type;
  return <>
    <div className="mandatory-candidates-table-scroll student-pending-table-scroll directory-scrollbar" role="region" aria-label="Pending requests table" tabIndex={0}>
      <table className="group-table mandatory-table student-pending-table">
        <caption className="visually-hidden">Pending requests</caption>
        <thead><tr><th scope="col">Type</th><th scope="col">Course code</th><th scope="col">Submitted</th></tr></thead>
        <tbody>{requests.map((request, index) => <tr key={requestKey(request, index)} className="mandatory-course-details-row" tabIndex={0} aria-haspopup="dialog"
          aria-label={`View ${labelFor(request)}${request.course ? ` for ${request.course.code}` : ""}`}
          onClick={event => { event.currentTarget.focus(); setSelectedKey(requestKey(request, index)); }}
          onKeyDown={event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setSelectedKey(requestKey(request, index)); } }}>
          <td>{labelFor(request)}</td><td><span className="mono">{request.course?.code || "—"}</span></td><td>{request.submittedAt ? formatDateTime(request.submittedAt) : "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {/* Keep each form mounted so closing a modal preserves unsaved decisions. */}
    {requests.map((request, index) => <PendingRequestModal key={requestKey(request, index)} request={request} label={labelFor(request)} open={selectedKey === requestKey(request, index)}
      onClose={() => setSelectedKey(null)} busy={busy} disabled={disabled} feedback={feedback} onDecision={onDecision} canDecide={canDecide} />)}
  </>;
}
