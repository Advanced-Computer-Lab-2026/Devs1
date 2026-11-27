import { useRef, useState } from "react";
import { operationToast } from "../utils/operationToast";

// Requirement 69: an explicit decision and response note are required for each
// pending request. Requirement identifiers are never displayed to users.
export default function MandatoryCourseRemovalDecision({ request, busy, disabled = false, onDecision, validateOnSubmit = false }) {
  const [status, setStatus] = useState("");
  const [responseNote, setResponseNote] = useState("");
  const [invalid, setInvalid] = useState({ decision: false, note: false });
  const decisionRef = useRef(null);
  const noteRef = useRef(null);
  const courseLabel = request.course?.code || "this course";
  const fieldPrefix = `removal-${request.requestId}`;

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy || disabled) return;
    const invalidDecision = !status;
    const invalidNote = !responseNote.trim() || responseNote.length > 2000;
    if (invalidDecision || invalidNote) {
      if (!validateOnSubmit) return;
      setInvalid({ decision: invalidDecision, note: invalidNote });
      const fields = [invalidDecision ? decisionRef.current : null, invalidNote ? noteRef.current : null].filter(Boolean);
      fields[0]?.focus();
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        fields.forEach(field => {
          field.getAnimations().forEach(animation => animation.cancel());
          field.animate([0, -5, 5, -4, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-in-out" });
        });
      }
      const description = responseNote.length > 2000 ? "Keep the response note to 2,000 characters or fewer."
        : invalidDecision && invalidNote ? "Choose a decision and enter a response note before saving."
          : invalidDecision ? "Choose a decision before saving." : "Enter a response note before saving.";
      operationToast.error({ key: `removal-validation-${request.requestId}`, title: "Decision cannot be saved", description });
      return;
    }
    setInvalid({ decision: false, note: false });
    onDecision(request.requestId, status, responseNote.trim());
  };

  return (
    <form className="removal-decision-form" aria-label={`Removal decision for ${courseLabel}`} onSubmit={handleSubmit} noValidate={validateOnSubmit}>
      <label htmlFor={`${fieldPrefix}-decision`}>Decision</label>
      <select ref={decisionRef} id={`${fieldPrefix}-decision`} value={status} onChange={(event) => { setStatus(event.target.value); setInvalid(current => ({ ...current, decision: false })); }} required disabled={busy || disabled}
        aria-invalid={invalid.decision || undefined} aria-describedby={invalid.decision ? `${fieldPrefix}-decision-error` : undefined}>
        <option value="">Select a decision</option>
        <option value="APPROVED">Approve removal</option>
        <option value="REJECTED">Reject removal</option>
      </select>
      {invalid.decision ? <span className="visually-hidden" id={`${fieldPrefix}-decision-error`}>Choose a decision before saving.</span> : null}
      <label htmlFor={`${fieldPrefix}-note`}>Response note</label>
      <textarea
        ref={noteRef}
        id={`${fieldPrefix}-note`}
        value={responseNote}
        onChange={(event) => { setResponseNote(event.target.value); setInvalid(current => ({ ...current, note: false })); }}
        aria-invalid={invalid.note || undefined}
        aria-describedby={invalid.note ? `${fieldPrefix}-note-error` : undefined}
        required
        maxLength={2000}
        rows={3}
        disabled={busy || disabled}
      />
      {invalid.note ? <span className="visually-hidden" id={`${fieldPrefix}-note-error`}>{responseNote.length > 2000 ? "Keep the response note to 2,000 characters or fewer." : "Enter a response note before saving."}</span> : null}
      <button className="primary-button action-text-button" type="submit" disabled={busy || disabled || (!validateOnSubmit && (!status || !responseNote.trim()))}
        aria-disabled={validateOnSubmit && (!status || !responseNote.trim() || responseNote.length > 2000) || undefined}>
        {busy ? "Saving decision..." : "Save decision"}
      </button>
    </form>
  );
}
