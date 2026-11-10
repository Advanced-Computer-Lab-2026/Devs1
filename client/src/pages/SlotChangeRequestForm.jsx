import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  createSlotChangeRequest,
  getMySlotChangeRequests,
  getSlotChangeErrorMessage,
} from "../api/slotChangeApi";

const COMPONENTS = [
  { type: "LECTURE", field: "lectureGroupNumber", label: "Lecture" },
  { type: "TUTORIAL", field: "tutorialGroupNumber", label: "Tutorial" },
  { type: "LAB", field: "labGroupNumber", label: "Lab" },
];
// Matches the create route's Joi limit (createSlotChangeBody).
const NOTE_LIMIT = 1000;
const DAY_LABEL = (day) => (day ? day.charAt(0) + day.slice(1).toLowerCase() : "");
const meetingText = (meeting) =>
  `${DAY_LABEL(meeting.day)} ${meeting.startTime}–${meeting.endTime} · Room ${meeting.room}` +
  (meeting.frequency === "BIWEEKLY" ? " (biweekly)" : "");

// Every assigned lecture, tutorial and lab group of the schedule, with its
// meetings taken from the weekly calendar the student is looking at.
const buildSlotOptions = (schedule) => {
  const options = [];
  for (const course of schedule.courses || []) {
    if (course.kind === "BACHELOR_PROJECT" || !course.courseOfferingId) continue;
    for (const component of COMPONENTS) {
      const groupNumber = course[component.field];
      if (groupNumber == null) continue;
      const meetings = (schedule.weeklyActivities || []).filter((activity) =>
        activity.courseId === course.courseId && activity.type === component.type);
      options.push({
        key: `${course.courseId}:${component.type}`,
        course,
        componentType: component.type,
        componentLabel: component.label,
        groupNumber,
        meetings,
      });
    }
  }
  return options;
};

// Requirement 40: while the completed schedule is Ready for Student Review, an
// Advising Student asks to change one assigned slot. The student never changes
// the slot directly; an Advisor or Coordinator decides the request.
export default function SlotChangeRequestForm({ schedule }) {
  const options = useMemo(() => buildSlotOptions(schedule), [schedule]);
  const [selectedKey, setSelectedKey] = useState("");
  const [note, setNote] = useState("");
  const [pendingKeys, setPendingKeys] = useState(new Set());
  const [pendingLoaded, setPendingLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [feedback, setFeedback] = useState({ text: "", type: "" });
  const [reloadPending, setReloadPending] = useState(0);
  const [fieldErrors, setFieldErrors] = useState({});
  const slotInput = useRef(null);
  const noteInput = useRef(null);

  useEffect(() => {
    let cancelled = false;
    getMySlotChangeRequests()
      .then((response) => {
        if (cancelled) return;
        const keys = (response.data.requests || [])
          .filter((request) => request.status === "PENDING" && request.course?.id)
          .map((request) => `${request.course.id}:${request.componentType}`);
        setPendingKeys(new Set(keys));
      })
      .catch(() => {
        // The form still works; the server rejects duplicate pending requests.
        if (!cancelled) setPendingKeys(new Set());
      })
      .finally(() => {
        if (!cancelled) setPendingLoaded(true);
      });
    return () => { cancelled = true; };
  }, [reloadPending]);

  const selected = options.find((option) => option.key === selectedKey) || null;
  const selectedIsPending = selected ? pendingKeys.has(selected.key) : false;
  const noteTooLong = note.trim().length > NOTE_LIMIT;
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current || !pendingLoaded || selectedIsPending || (selected && !selected.meetings.length)) return;
    const errors = {};
    if (!selected) errors.slot = "Select the course and lecture, tutorial or lab slot you want to change.";
    if (noteTooLong) errors.note = `Keep the preference note to ${NOTE_LIMIT.toLocaleString()} characters or fewer.`;
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      (errors.slot ? slotInput : noteInput).current?.focus();
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setFeedback({ text: "", type: "" });
    const [meeting] = selected.meetings;
    const trimmedNote = note.trim();
    try {
      const response = await createSlotChangeRequest({
        course: selected.course.courseId,
        componentType: selected.componentType,
        currentSlot: {
          courseOffering: selected.course.courseOfferingId,
          groupNumber: selected.groupNumber,
          day: meeting.day,
          startTime: meeting.startTime,
          endTime: meeting.endTime,
          room: meeting.room,
        },
        ...(trimmedNote ? { preferenceNote: trimmedNote } : {}),
      });
      setFeedback({
        text: `${response.data?.message || "Slot-change request submitted successfully."} ` +
          `${selected.course.code} ${selected.componentLabel.toLowerCase()} group ${selected.groupNumber} is now awaiting a decision.`,
        type: "success",
      });
      setPendingKeys((keys) => new Set([...keys, selected.key]));
      setSelectedKey("");
      setNote("");
    } catch (error) {
      setFeedback({ text: getSlotChangeErrorMessage(error, "Unable to submit the slot-change request."), type: "error" });
      // A duplicate may have been created from another tab; refresh the markers.
      if (error.response?.status === 409) setReloadPending((value) => value + 1);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="admin-panel slot-change-request-panel no-print" aria-labelledby="slot-change-request-title">
      <div className="panel-header">
        <div>
          <h2 className="panel-title" id="slot-change-request-title">Request a slot change</h2>
          <p className="admin-hint">
            Ask your Advisor to move one lecture, tutorial or lab to a different group before your schedule is processed.
            Your slot only changes if the request is approved.
          </p>
        </div>
        <Link className="secondary-button" to="/my/slot-change-requests">My slot-change requests</Link>
      </div>

      {feedback.text ? (
        <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}{" "}
          {feedback.type === "success" ? <Link to="/my/slot-change-requests">View your requests</Link> : null}
        </p>
      ) : null}

      {!options.length ? (
        <p className="admin-hint">Your schedule has no lecture, tutorial or lab slots that can be changed.</p>
      ) : (
        <form className="slot-change-request-form" onSubmit={handleSubmit} noValidate>
          <label htmlFor="slot-change-slot">Slot to change</label>
          <select
            id="slot-change-slot"
            ref={slotInput}
            value={selectedKey}
            onChange={(event) => { setSelectedKey(event.target.value); setFeedback({ text: "", type: "" }); setFieldErrors(current => ({ ...current, slot: "" })); }}
            disabled={submitting}
            required
            aria-invalid={Boolean(fieldErrors.slot)}
            aria-describedby={fieldErrors.slot ? "slot-change-slot-error" : undefined}
          >
            <option value="">Select a course and component</option>
            {options.map((option) => (
              <option key={option.key} value={option.key}>
                {option.course.code} · {option.componentLabel} group {option.groupNumber}
                {pendingKeys.has(option.key) ? " (request pending)" : ""}
              </option>
            ))}
          </select>
          {fieldErrors.slot && <p className="workflow-field-error" id="slot-change-slot-error" role="alert">{fieldErrors.slot}</p>}

          {selected ? (
            <div className="slot-change-current" aria-live="polite">
              <strong>Current {selected.componentLabel.toLowerCase()} slot</strong>
              <span>{selected.course.code} · {selected.course.name} · group {selected.groupNumber}</span>
              {selected.meetings.length ? (
                <ul>
                  {selected.meetings.map((meeting) => (
                    <li key={`${meeting.day}-${meeting.startTime}`}>{meetingText(meeting)}</li>
                  ))}
                </ul>
              ) : (
                <span className="feedback feedback-error" role="alert">
                  The meeting times for this slot are unavailable, so it cannot be requested. Contact your Advisor.
                </span>
              )}
              {selectedIsPending ? (
                <span className="admin-hint" role="status">
                  You already have a pending request for this slot. Withdraw it from{" "}
                  <Link to="/my/slot-change-requests">your requests</Link> to submit a new one.
                </span>
              ) : null}
            </div>
          ) : null}

          <label htmlFor="slot-change-note">Preference note (optional)</label>
          <textarea
            id="slot-change-note"
            ref={noteInput}
            value={note}
            onChange={(event) => { setNote(event.target.value); setFieldErrors(current => ({ ...current, note: "" })); }}
            placeholder="For example: a preferred group or day."
            rows={3}
            disabled={submitting}
            aria-invalid={noteTooLong}
            aria-describedby={`slot-change-note-count${fieldErrors.note ? " slot-change-note-error" : ""}`}
          />
          {fieldErrors.note && <p className="workflow-field-error" id="slot-change-note-error" role="alert">{fieldErrors.note}</p>}
          <span id="slot-change-note-count" className={`slot-change-note-count${noteTooLong ? " is-over" : ""}`}>
            {note.trim().length}/{NOTE_LIMIT}{noteTooLong ? " · The note is too long." : ""}
          </span>

          <div className="slot-change-request-actions">
            <button className="primary-button" type="submit" disabled={submitting || !pendingLoaded || selectedIsPending || Boolean(selected && !selected.meetings.length)}>
              {submitting ? "Submitting request..." : "Submit request"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
