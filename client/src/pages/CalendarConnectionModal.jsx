import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import CalendarConnectionPanel from "./CalendarConnectionPanel";
import "./calendarConnection.css";

export default function CalendarConnectionModal({ scheduleStatus }) {
  const dialogRef = useRef(null);
  const [params] = useSearchParams();
  const calendarResult = params.get("calendar");

  useEffect(() => {
    if (["connected", "denied"].includes(calendarResult) && !dialogRef.current.open) dialogRef.current.showModal();
  }, [calendarResult]);

  return <>
    <button type="button" className="schedule-calendar-trigger no-print" aria-haspopup="dialog"
      onClick={() => dialogRef.current.showModal()}>Google Calendar</button>
    {createPortal(<dialog ref={dialogRef} className="calendar-connection-dialog directory-scrollbar no-print"
      aria-label="Google Calendar" onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialogRef.current.close();
      }}>
      <button type="button" className="calendar-dialog-close" aria-label="Close Google Calendar"
        onClick={() => dialogRef.current.close()}>✕</button>
      <CalendarConnectionPanel scheduleStatus={scheduleStatus} />
    </dialog>, document.body)}
  </>;
}
