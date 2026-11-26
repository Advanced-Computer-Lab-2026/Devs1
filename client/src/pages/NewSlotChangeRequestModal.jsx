import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { getStudentSchedule } from "../api/scheduleApi";
import { getSlotChangeErrorMessage } from "../api/slotChangeApi";
import SlotChangeRequestForm from "./SlotChangeRequestForm";

export default function NewSlotChangeRequestModal({ onClose, onSubmitted, onScheduleLoaded }) {
  const dialogRef = useRef(null);
  const loadedCallback = useRef(onScheduleLoaded);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useLayoutEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { dialog.close(); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    getStudentSchedule().then(({ data }) => {
      if (cancelled) return;
      setState({ schedule: data });
      loadedCallback.current(data);
    }).catch((error) => {
      if (!cancelled) setState({ error: getSlotChangeErrorMessage(error, "Unable to load your schedule. Please try again.") });
    });
    return () => { cancelled = true; };
  }, [retry]);

  return <dialog ref={dialogRef} className="modal-content new-slot-change-dialog" aria-labelledby="new-slot-change-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="new-slot-change-heading">
      <h2 className="modal-title" id="new-slot-change-title">New slot-change request</h2>
      <button className="close-icon-btn" type="button" aria-label="Close new request" onClick={onClose} disabled={busy}>&times;</button>
    </header>
    {!state ? <ContentSkeleton label="Loading your assigned slots...">
      <p className="modal-description">Ask your Advisor to move one lecture, tutorial or lab to a different group before your schedule is processed. Your slot only changes if the request is approved.</p>
      <div className="slot-change-request-form"><label>Slot to change</label><SkeletonLine className="slot-change-input-skeleton" /><label>Preference note (optional)</label><SkeletonLine className="slot-change-note-skeleton" /><SkeletonLine width="140px" /></div>
    </ContentSkeleton> : state.error ? <>
      <p role="alert">{state.error}</p>
      <button className="secondary-button" type="button" onClick={() => { setState(null); setRetry((value) => value + 1); }}>Try again</button>
    </> : state.schedule.status !== "READY_FOR_STUDENT_REVIEW" ?
      <p role="status">Your schedule must be ready for student review before you can submit a new slot-change request.</p> :
      <SlotChangeRequestForm schedule={state.schedule} embedded onSubmitted={onSubmitted} onBusyChange={setBusy} />}
  </dialog>;
}
