import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { seasonLabel } from "./advisingFormat";
import { mandatoryTermAvailability } from "./mandatoryCourseFormat";

export default function MandatoryCourseDetailsModal({ course, term, onClose, children }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return createPortal(<dialog ref={dialogRef} className={`coordinator-history-dialog mandatory-course-details-dialog${children ? " student-pending-request-dialog" : ""} directory-scrollbar`} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    <header className="coordinator-history-dialog-heading">
      <div><div className="mandatory-course-details-title"><h2 id={titleId}>{course.code}</h2>{course.requiredThisTerm ? <span className="status-badge mandatory-details-tag">Mandatory</span> : null}</div><p className="mandatory-course-details-name">{course.name}</p></div>
      <button type="button" className="page-back-button" aria-label="Close mandatory course details" onClick={onClose}>✕</button>
    </header>
    <dl className="coordinator-history-detail-grid">
      <div><dt>Mandatory status</dt><dd>{course.requiredThisTerm ? "Mandatory this term" : "To repeat when available"}</dd></div>
      <div><dt>Reason</dt><dd>{course.reasons.map(reason => ({ FAILED: "Failed", UNATTENDED: "Unattended" })[reason] || reason).join(" · ")}</dd></div>
      <div><dt>Last attempt</dt><dd>{seasonLabel(course.lastAttempt.term.season)} {course.lastAttempt.term.academicYear}</dd></div>
      <div><dt>Grade</dt><dd>{course.lastAttempt.grade || "—"}</dd></div>
      <div><dt>Credit hours</dt><dd>{course.creditHours}</dd></div>
      <div><dt>This term</dt><dd>{mandatoryTermAvailability(course, term)}</dd></div>
      <div className="coordinator-history-detail-reason"><dt>Removal request</dt><dd className={course.removalPending ? "mandatory-details-pending" : undefined}>{course.removalPending ? "Removal requested, awaiting Coordinator decision" : "No pending removal request"}</dd></div>
    </dl>
    {children}
  </dialog>, document.body);
}
