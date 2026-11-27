import { useRef } from "react";
import { createPortal } from "react-dom";
import AdvisingScheduleProcessingPanel from "./AdvisingScheduleProcessingPanel";
import "./advisorScheduleProcessingModal.css";

export default function AdvisorScheduleProcessingModal({ studentId, onChanged }) {
  const dialogRef = useRef(null);
  return <>
    <button type="button" className="primary-button advisor-schedule-processing-trigger no-print"
      aria-haspopup="dialog" onClick={() => dialogRef.current.showModal()}>Schedule processing</button>
    {createPortal(<dialog ref={dialogRef} className="advisor-schedule-processing-dialog directory-scrollbar"
      aria-label="Schedule processing" onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialogRef.current.close();
      }}>
      <button type="button" className="advisor-processing-close" aria-label="Close schedule processing"
        onClick={() => dialogRef.current.close()}>✕</button>
      <AdvisingScheduleProcessingPanel studentId={studentId} onChanged={onChanged} />
    </dialog>, document.body)}
  </>;
}
