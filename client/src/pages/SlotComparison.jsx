import { useEffect, useState } from "react";
import { getSlotChangeComparison, getSlotChangeErrorMessage } from "../api/slotChangeApi";

function ComparisonRow({ group, current = false }) {
  return (
    <tr>
      <th scope="row">{current ? "Current" : "Alternative"} group {group.groupNumber}
        {group.isRequested && <div>Student requested</div>}
      </th>
      <td>{group.slots.map((slot) => (
        <div key={slot.id}>
          {slot.day} {slot.startTime}–{slot.endTime} · Room {slot.room}
          {slot.frequency === "BIWEEKLY" ? " (biweekly)" : ""}
        </div>
      ))}</td>
      <td>{group.remainingSeats} remaining
        {group.slots.map((slot) => (
          <div key={slot.id}>{slot.day} {slot.startTime}: {slot.assignedStudentCount}/{slot.maximumCapacity} occupied</div>
        ))}
      </td>
      <td>{group.clashes.length ? <ul>{group.clashes.map((clash, index) => (
        <li key={index}>{clash.courseCode} {clash.componentType}
          {clash.groupNumber != null ? ` group ${clash.groupNumber}` : ""}: {clash.day} {clash.startTime}–{clash.endTime}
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
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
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
    <section className="admin-panel slot-comparison" aria-label="Slot comparison" aria-busy={!result && !error}>
      <div className="slot-comparison-heading">
        <h2>Compare slots</h2>
        <button type="button" className="secondary-button" onClick={onClose}>Close comparison</button>
      </div>
      {error ? <div role="alert" className="slot-comparison-error"><p>{error}</p>
        <button type="button" className="secondary-button" onClick={() => {
          setError(""); setResult(null); setAttempt((value) => value + 1);
        }}>Retry comparison</button>
      </div> : !result ? <p role="status">Loading slot comparison...</p> : <>
        <h3>{result.student.fullName} ({result.student.studentId}) · {result.course.code} · {result.componentType}</h3>
        <p>All meetings in a group are compared together. Seats reflect current offering counts and are not reserved.
          Biweekly meetings are checked for overlaps because week parity is not recorded.</p>
        {result.snapshotChanged && <p role="status">The current assignment has changed since submission. The comparison shows the live schedule.</p>}
        <div style={{ overflowX: "auto" }}>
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
  );
}
