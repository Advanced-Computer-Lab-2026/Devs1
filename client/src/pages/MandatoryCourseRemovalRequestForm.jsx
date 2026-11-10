import { useRef, useState } from "react";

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
  const [errors, setErrors] = useState({});
  const typeInput = useRef(null);
  const reasonInput = useRef(null);
  const fieldPrefix = `removal-request-${course.courseId}`;
  const selected = REMOVAL_REASON_OPTIONS.find((option) => option.value === reasonType);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy || disabled) return;
    const nextErrors = {};
    if (!selected) nextErrors.reasonType = "Select a reason for removing this course.";
    if (!reason.trim()) nextErrors.reason = "Explain why this course should be removed for the Coordinator.";
    else if (reason.trim().length > 2000) nextErrors.reason = "Keep the explanation to 2,000 characters or fewer.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      (nextErrors.reasonType ? typeInput : reasonInput).current?.focus();
      return;
    }
    onSubmit(course.courseId, reasonType, reason.trim());
  };

  return (
    <form className="removal-decision-form" aria-label={`Removal request for ${course.code}`} onSubmit={handleSubmit} noValidate>
      <label htmlFor={`${fieldPrefix}-type`}>Reason</label>
      <select ref={typeInput} id={`${fieldPrefix}-type`} value={reasonType} onChange={(event) => {
        setReasonType(event.target.value);
        setErrors(current => ({ ...current, reasonType: "" }));
      }} required disabled={busy || disabled} aria-invalid={Boolean(errors.reasonType)}
        aria-describedby={[selected && `${fieldPrefix}-hint`, errors.reasonType && `${fieldPrefix}-type-error`].filter(Boolean).join(" ") || undefined}>
        <option value="">Select a reason</option>
        {REMOVAL_REASON_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {errors.reasonType && <p className="removal-field-error" id={`${fieldPrefix}-type-error`} role="alert">{errors.reasonType}</p>}
      {selected ? <span className="cell-secondary" id={`${fieldPrefix}-hint`}>{selected.hint}</span> : null}
      <label htmlFor={`${fieldPrefix}-reason`}>Explanation for the Coordinator</label>
      <textarea
        id={`${fieldPrefix}-reason`}
        ref={reasonInput}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setErrors(current => ({ ...current, reason: "" }));
        }}
        required
        maxLength={2000}
        rows={3}
        disabled={busy || disabled}
        aria-invalid={Boolean(errors.reason)}
        aria-describedby={errors.reason ? `${fieldPrefix}-reason-error` : undefined}
      />
      {errors.reason && <p className="removal-field-error" id={`${fieldPrefix}-reason-error`} role="alert">{errors.reason}</p>}
      <div className="removal-request-actions">
        <button className="primary-button" type="submit" disabled={busy || disabled}>
          {busy ? "Sending request..." : "Send request"}
        </button>
        <button className="secondary-button" type="button" onClick={onCancel} disabled={busy || disabled}>Cancel</button>
      </div>
    </form>
  );
}
