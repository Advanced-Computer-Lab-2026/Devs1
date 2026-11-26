import ContentSkeleton from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useRef, useState } from "react";
import { getSlotChangeComparison, getSlotChangeErrorMessage } from "../api/slotChangeApi";

function ComparisonRow({ group, current = false }) {
  return (
    <tr>
      <th scope="row">{current ? "Current" : "Alternative"} group {group.groupNumber}
        {group.isRequested && <div>Student requested</div>}
      </th>
      <td>{group.slots.map((slot) => (
        <div key={slot.id}>
          {slot.day} {formatTime(slot.startTime)}–{formatTime(slot.endTime)} · Room {slot.room}
          {slot.frequency === "BIWEEKLY" ? " (biweekly)" : ""}
        </div>
      ))}</td>
      <td>{group.remainingSeats} remaining
        {group.slots.map((slot) => (
          <div key={slot.id}>{slot.day} {formatTime(slot.startTime)}: {slot.assignedStudentCount}/{slot.maximumCapacity} occupied</div>
        ))}
      </td>
      <td>{group.clashes.length ? <ul>{group.clashes.map((clash, index) => (
        <li key={index}>{clash.courseCode} {clash.componentType}
          {clash.groupNumber != null ? ` group ${clash.groupNumber}` : ""}: {clash.day} {formatTime(clash.startTime)}–{formatTime(clash.endTime)}
        </li>
      ))}</ul> : "No timetable clashes"}</td>
      <td>
        {current ? "Currently assigned" : group.available ? "Available" : "Unavailable"}
        {!current && group.remainingSeats === 0 && <div>Full</div>}
        {group.restrictions.map((restriction) => <div key={restriction}>{restriction}</div>)}
      </td>
    </tr>
  );
}

export default function SlotComparison({ requestId, onClose }) {
  const dialogRef = useRef(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const dismiss = () => {
    dialogRef.current.close();
    onClose();
  };

  useEffect(() => {
    let cancelled = false;
    getSlotChangeComparison(requestId).then(({ data }) => {
      if (!cancelled) setResult(data);
    }).catch((err) => {
      if (!cancelled) setError(getSlotChangeErrorMessage(err, "Unable to compare slots."));
    });
    return () => { cancelled = true; };
  }, [requestId, attempt]);

  return (
    <dialog
      ref={dialogRef}
      className="slot-comparison-dialog"
      aria-label="Slot comparison"
      aria-busy={!result && !error}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
    >
      <section className="slot-comparison">
        <div className="slot-comparison-heading">
          <h2>Compare slots</h2>
          <button type="button" className="slot-change-details-close" aria-label="Close comparison" onClick={dismiss}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        {error ? <div role="alert" className="slot-comparison-error"><p>{error}</p>
          <button type="button" className="secondary-button action-text-button" onClick={() => {
            setError(""); setResult(null); setAttempt((value) => value + 1);
          }}>Retry comparison</button>
        </div> : !result ? <ContentSkeleton variant="table" columns={["Group", "Meetings", "Seats", "Timetable clashes", "Availability"]} label="Loading slot comparison..." /> : <>
          <div className="slot-comparison-summary">
            <h3>{result.student.fullName}</h3>
            <p className="slot-comparison-student-id">{result.student.studentId}</p>
            <p>{result.course.code} · {result.componentType}</p>
          </div>
          <p>All meetings in a group are compared together. Seats reflect current offering counts and are not reserved.
            Biweekly meetings are checked for overlaps because week parity is not recorded.</p>
          {result.snapshotChanged && <p role="status">The current assignment has changed since submission. The comparison shows the live schedule.</p>}
          <div className="slot-comparison-table-wrap" role="region" aria-label="Slot comparison table" tabIndex={0}>
            <table>
              <thead><tr><th>Group</th><th>Meetings</th><th>Seats</th><th>Timetable clashes</th><th>Availability</th></tr></thead>
              <tbody>
                <ComparisonRow group={result.current} current />
                {result.alternatives.map((group) => <ComparisonRow key={group.groupNumber} group={group} />)}
              </tbody>
            </table>
          </div>
          {!result.alternatives.length && <p>No alternative groups are offered for this component and student major.</p>}
        </>}
      </section>
    </dialog>
  );
}
