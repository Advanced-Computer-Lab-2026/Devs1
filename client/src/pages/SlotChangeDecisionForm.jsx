import { formatTime } from "../utils/timeFormat";
import { useEffect, useState } from "react";
import { getSlotChangeComparison, getSlotChangeErrorMessage } from "../api/slotChangeApi";

const NOTE_LIMIT = 500;
const DAY_LABEL = (day) => (day ? day.charAt(0) + day.slice(1).toLowerCase() : "");
const meetingsText = (slots) => slots.map((slot) =>
  `${DAY_LABEL(slot.day)} ${formatTime(slot.startTime)}–${formatTime(slot.endTime)} · Room ${slot.room}`).join("; ");

// Why an alternative cannot be chosen, in the order the server checks it.
const unavailableReason = (group) => {
  if (group.remainingSeats <= 0) return "Full";
  if (group.clashes.length) {
    return `Clashes with ${[...new Set(group.clashes.map((clash) => clash.courseCode))].join(", ")}`;
  }
  return group.restrictions.join(" ") || "Unavailable";
};

// Requirement 48: approve with the exact replacement group, or reject, with an
// optional response note. Alternatives come from the Requirement 47
// comparison, so the same capacity and clash rules apply.
export default function SlotChangeDecisionForm({ request, busy, refreshKey, onDecision }) {
  const [decision, setDecision] = useState("");
  const [groupNumber, setGroupNumber] = useState("");
  const [note, setNote] = useState("");
  const [comparison, setComparison] = useState({ key: null, result: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  const comparisonKey = `${request.id}:${refreshKey}:${attempt}`;
  const needsComparison = decision === "APPROVED";

  useEffect(() => {
    if (!needsComparison) return undefined;
    let cancelled = false;
    getSlotChangeComparison(request.id)
      .then(({ data }) => { if (!cancelled) setComparison({ key: comparisonKey, result: data, error: "" }); })
      .catch((error) => {
        if (!cancelled) setComparison({ key: comparisonKey, result: null,
          error: getSlotChangeErrorMessage(error, "Unable to load the available replacement slots.") });
      });
    return () => { cancelled = true; };
  }, [needsComparison, request.id, comparisonKey]);

  const loaded = comparison.key === comparisonKey ? comparison : null;
  const alternatives = loaded?.result?.alternatives || [];
  const chosen = alternatives.find((group) => String(group.groupNumber) === groupNumber && group.available);
  const noteTooLong = note.trim().length > NOTE_LIMIT;
  const canSubmit = !busy && !noteTooLong &&
    (decision === "REJECTED" || (decision === "APPROVED" && Boolean(chosen)));

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    const trimmed = note.trim();
    const body = decision === "APPROVED"
      ? { decision, replacementSlot: { courseOffering: request.currentSlot.courseOffering, groupNumber: chosen.groupNumber } }
      : { decision };
    if (trimmed) body.responseNote = trimmed;
    onDecision(body, chosen);
  };

  const component = request.componentType.toLowerCase();

  return (
    <form className="slot-change-decision-form" aria-label={`Decision for ${request.course.code} ${component} request`} onSubmit={handleSubmit} noValidate>
      <h3 className="panel-title">Decide this request</h3>
      <fieldset disabled={busy}>
        <legend>Decision</legend>
        <label className="slot-change-choice">
          <input type="radio" name="slot-change-decision" value="APPROVED" checked={decision === "APPROVED"}
            onChange={() => setDecision("APPROVED")} />
          Approve and choose the replacement {component} group
        </label>
        <label className="slot-change-choice">
          <input type="radio" name="slot-change-decision" value="REJECTED" checked={decision === "REJECTED"}
            onChange={() => { setDecision("REJECTED"); setGroupNumber(""); }} />
          Reject and keep the current slot
        </label>
      </fieldset>

      {decision === "APPROVED" ? (
        <fieldset className="slot-change-alternatives" disabled={busy} aria-busy={!loaded}>
          <legend>Replacement {component} group</legend>
          {!loaded ? <p className="admin-hint loading-indicator" role="status">Loading available groups...</p> : null}
          {loaded?.error ? (
            <div role="alert" className="feedback feedback-error">
              {loaded.error}{" "}
              <button type="button" className="secondary-button action-text-button" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
            </div>
          ) : null}
          {loaded?.result && !alternatives.length ? (
            <p className="admin-hint">No other {component} groups are offered for this course and the student's major.</p>
          ) : null}
          {alternatives.map((group) => (
            <label key={group.groupNumber} className={`slot-change-choice${group.available ? "" : " is-unavailable"}`}>
              <input type="radio" name="slot-change-replacement" value={group.groupNumber}
                checked={groupNumber === String(group.groupNumber)} disabled={!group.available}
                onChange={(event) => setGroupNumber(event.target.value)} />
              <span>
                <strong>Group {group.groupNumber}</strong>
                {group.isRequested ? " · Student's preference" : ""}
                <span className="cell-secondary">{meetingsText(group.slots)}</span>
                <span className="cell-secondary">
                  {group.available ? `${group.remainingSeats} seat${group.remainingSeats === 1 ? "" : "s"} remaining` : unavailableReason(group)}
                </span>
              </span>
            </label>
          ))}
          {loaded?.result && alternatives.length > 0 && !alternatives.some((group) => group.available) ? (
            <p className="admin-hint" role="status">No group can be approved right now. You can reject the request instead.</p>
          ) : null}
        </fieldset>
      ) : null}

      <label htmlFor={`slot-change-response-${request.id}`}>Response note (optional)</label>
      <textarea
        id={`slot-change-response-${request.id}`}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={3}
        disabled={busy}
        aria-invalid={noteTooLong}
        aria-describedby={`slot-change-response-count-${request.id}`}
      />
      <span id={`slot-change-response-count-${request.id}`} className={`slot-change-note-count${noteTooLong ? " is-over" : ""}`}>
        {note.trim().length}/{NOTE_LIMIT}{noteTooLong ? " · The note is too long." : ""}
      </span>

      <div className="slot-change-request-actions">
        <button className="primary-button action-text-button" type="submit" disabled={!canSubmit}>
          {busy ? "Saving decision..."
            : decision === "APPROVED" ? (chosen ? `Approve · move to group ${chosen.groupNumber}` : "Choose a replacement group")
              : decision === "REJECTED" ? "Reject request" : "Choose a decision"}
        </button>
      </div>
    </form>
  );
}
