import { useState } from "react";

// Requirement 69: an explicit decision and response note are required for each
// pending request. Requirement identifiers are never displayed to users.
export default function MandatoryCourseRemovalDecision({ request, busy, disabled = false, onDecision }) {
  const [status, setStatus] = useState("");
  const [responseNote, setResponseNote] = useState("");
  const courseLabel = request.course?.code || "this course";
  const fieldPrefix = `removal-${request.requestId}`;

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy || disabled || !status || !responseNote.trim()) return;
    onDecision(request.requestId, status, responseNote.trim());
  };

  return (
    <form className="removal-decision-form" aria-label={`Removal decision for ${courseLabel}`} onSubmit={handleSubmit}>
      <label htmlFor={`${fieldPrefix}-decision`}>Decision</label>
      <select id={`${fieldPrefix}-decision`} value={status} onChange={(event) => setStatus(event.target.value)} required disabled={busy || disabled}>
        <option value="">Select a decision</option>
        <option value="APPROVED">Approve removal</option>
        <option value="REJECTED">Reject removal</option>
      </select>
      <label htmlFor={`${fieldPrefix}-note`}>Response note</label>
      <textarea
        id={`${fieldPrefix}-note`}
        value={responseNote}
        onChange={(event) => setResponseNote(event.target.value)}
        required
        maxLength={2000}
        rows={3}
        disabled={busy || disabled}
      />
      <button className="primary-button action-text-button" type="submit" disabled={busy || disabled || !status || !responseNote.trim()}>
        {busy ? "Saving decision..." : "Save decision"}
      </button>
    </form>
  );
}
