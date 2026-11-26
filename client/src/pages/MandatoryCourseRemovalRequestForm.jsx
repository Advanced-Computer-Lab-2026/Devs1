import { useState } from "react";

// Requirement 64: the cases an Advisor may give when asking to remove a
// mandatory course. The server checks each case against the transcript.
const REMOVAL_REASON_OPTIONS = [
  {
    value: "MAKEUP_ELIGIBILITY",
    label: "Makeup eligibility",
    hint: "The course is still eligible for a first makeup, or a second makeup with only one or two failed courses.",
  },
  {
    value: "DEFERRAL_OVER_157_HOURS",
    label: "Deferral after more than 157 completed hours",
    hint: "The student has completed more than 157 credit hours.",
  },
  {
    value: "RESTRICTED_PAIR_CONFLICT",
    label: "Restricted CS, Math or Physics pair",
    hint: "Taking this course would place a restricted pair of CS, Math or Physics courses in the same term.",
  },
];

export default function MandatoryCourseRemovalRequestForm({ course, busy, disabled = false, onSubmit, onCancel }) {
  const [reasonType, setReasonType] = useState("");
  const [reason, setReason] = useState("");
  const fieldPrefix = `removal-request-${course.courseId}`;
  const selected = REMOVAL_REASON_OPTIONS.find((option) => option.value === reasonType);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy || disabled || !reasonType || !reason.trim()) return;
    onSubmit(course.courseId, reasonType, reason.trim());
  };

  return (
    <form className="removal-decision-form" aria-label={`Removal request for ${course.code}`} onSubmit={handleSubmit}>
      <label htmlFor={`${fieldPrefix}-type`}>Reason</label>
      <select id={`${fieldPrefix}-type`} value={reasonType} onChange={(event) => setReasonType(event.target.value)}
        required disabled={busy || disabled}>
        <option value="">Select a reason</option>
        {REMOVAL_REASON_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {selected ? <span className="cell-secondary">{selected.hint}</span> : null}
      <label htmlFor={`${fieldPrefix}-reason`}>Explanation for the Coordinator</label>
      <textarea
        id={`${fieldPrefix}-reason`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        required
        maxLength={2000}
        rows={3}
        disabled={busy || disabled}
      />
      <div className="removal-request-actions">
        <button className="primary-button action-text-button" type="submit" disabled={busy || disabled || !reasonType || !reason.trim()}>
          {busy ? "Sending request..." : "Send request"}
        </button>
        <button className="secondary-button" type="button" onClick={onCancel} disabled={busy || disabled}>Cancel</button>
      </div>
    </form>
  );
}
