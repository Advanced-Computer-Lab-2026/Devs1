import { useRef, useState } from "react";

// Requirement 69: an explicit decision and response note are required for each
// pending request. Requirement identifiers are never displayed to users.
export default function MandatoryCourseRemovalDecision({ request, busy, disabled = false, onDecision }) {
  const [status, setStatus] = useState("");
  const [responseNote, setResponseNote] = useState("");
  const [errors, setErrors] = useState({});
  const decisionInput = useRef(null);
  const noteInput = useRef(null);
  const courseLabel = request.course?.code || "this course";
  const fieldPrefix = `removal-${request.requestId}`;

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy || disabled) return;
    const nextErrors = {};
    if (!["APPROVED", "REJECTED"].includes(status)) nextErrors.status = "Choose whether to approve or reject this removal.";
    if (!responseNote.trim()) nextErrors.responseNote = "Add a response note explaining your decision.";
    else if (responseNote.trim().length > 2000) nextErrors.responseNote = "Keep the response note to 2,000 characters or fewer.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      (nextErrors.status ? decisionInput : noteInput).current?.focus();
      return;
    }
    onDecision(request.requestId, status, responseNote.trim());
  };

  return (
    <form className="removal-decision-form" aria-label={`Removal decision for ${courseLabel}`} onSubmit={handleSubmit} noValidate>
      <label htmlFor={`${fieldPrefix}-decision`}>Decision</label>
      <select ref={decisionInput} id={`${fieldPrefix}-decision`} value={status} onChange={(event) => {
        setStatus(event.target.value);
        setErrors(current => ({ ...current, status: "" }));
      }} required disabled={busy || disabled} aria-invalid={Boolean(errors.status)}
        aria-describedby={errors.status ? `${fieldPrefix}-decision-error` : undefined}>
        <option value="">Select a decision</option>
        <option value="APPROVED">Approve removal</option>
        <option value="REJECTED">Reject removal</option>
      </select>
      {errors.status && <p className="removal-field-error" id={`${fieldPrefix}-decision-error`} role="alert">{errors.status}</p>}
      <label htmlFor={`${fieldPrefix}-note`}>Response note</label>
      <textarea
        id={`${fieldPrefix}-note`}
        ref={noteInput}
        value={responseNote}
        onChange={(event) => {
          setResponseNote(event.target.value);
          setErrors(current => ({ ...current, responseNote: "" }));
        }}
        required
        maxLength={2000}
        rows={3}
        disabled={busy || disabled}
        aria-invalid={Boolean(errors.responseNote)}
        aria-describedby={errors.responseNote ? `${fieldPrefix}-note-error` : undefined}
      />
      {errors.responseNote && <p className="removal-field-error" id={`${fieldPrefix}-note-error`} role="alert">{errors.responseNote}</p>}
      <button className="primary-button" type="submit" disabled={busy || disabled}>
        {busy ? "Saving decision..." : "Save decision"}
      </button>
    </form>
  );
}
