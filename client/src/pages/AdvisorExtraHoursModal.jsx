import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import "./advisorScheduleProcessingModal.css";
import "./advisorExtraHoursModal.css";

export default function AdvisorExtraHoursModal({ open, onClose, children }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return createPortal(<dialog ref={dialogRef} className="advisor-schedule-processing-dialog advisor-extra-hours-dialog directory-scrollbar"
    aria-label="Extra hours" onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    <button type="button" className="advisor-processing-close" aria-label="Close extra hours" onClick={onClose}>✕</button>
    {children}
  </dialog>, document.body);
}
