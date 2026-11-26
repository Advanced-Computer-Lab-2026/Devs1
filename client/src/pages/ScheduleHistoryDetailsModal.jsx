import { useEffect, useRef } from "react";

const actions = { PROCESSED: "Processed", REOPENED: "Reopened" };
const roles = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", ADMINISTRATOR: "Administrator" };

export default function ScheduleHistoryDetailsModal({ entry, studentId, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return <dialog ref={dialogRef} className="coordinator-history-dialog directory-scrollbar" aria-labelledby="coordinator-history-dialog-title"
    onClose={() => { if (!dialogRef.current.open) onClose(); }} onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
    }}>
    <div className="coordinator-history-dialog-heading">
      <h2 id="coordinator-history-dialog-title">Schedule history details</h2>
      <button type="button" className="page-back-button" aria-label="Close schedule history details" onClick={() => dialogRef.current.close()}>✕</button>
    </div>
    <dl className="coordinator-history-detail-grid">
      <div><dt>Student ID</dt><dd>{entry.studentId || studentId}</dd></div>
      {entry.studentName ? <div><dt>Student name</dt><dd>{entry.studentName}</dd></div> : null}
      <div><dt>Date and time</dt><dd>{entry.occurredAt ? new Date(entry.occurredAt).toLocaleString("en-US", { hour12: true }) : "—"}</dd></div>
      <div><dt>Academic term</dt><dd>{entry.academicTerm || "—"}</dd></div>
      <div><dt>Action</dt><dd>{actions[entry.action] || entry.action}</dd></div>
      <div><dt>Schedule version</dt><dd>Version {entry.scheduleVersion}</dd></div>
      <div><dt>Staff member</dt><dd>{entry.staff.fullName}</dd></div>
      <div><dt>Staff email</dt><dd>{entry.staff.email}</dd></div>
      <div><dt>Staff role</dt><dd>{roles[entry.staff.role] || entry.staff.role}</dd></div>
      <div className="coordinator-history-detail-reason"><dt>Reopening reason</dt><dd>{entry.action === "REOPENED" ? entry.reopeningReason || "—" : "Not applicable"}</dd></div>
    </dl>
  </dialog>;
}
