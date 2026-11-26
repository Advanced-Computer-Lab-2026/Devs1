import "./directoryScrollbar.css";

const ACTION_LABELS = { PROCESSED: "Processed", REOPENED: "Reopened" };
const ROLE_LABELS = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", ADMINISTRATOR: "Administrator" };
const formatDate = (value) => (value ? new Date(value).toLocaleString("en-US", { hour12: true }) : "—");

// Requirement 123: each recorded entry shows the student ID, action, schedule
// version, staff member's full name, GUC email and role, date and time, and the
// reopening reason when applicable. Entries are read-only.
export default function ScheduleHistoryTable({ entries, showStudent = true, emptyText, directoryLayout = false, scrollRef, compact = false, onSelect }) {
  if (!entries.length) return <p className="admin-hint">{emptyText || "No schedule processing or reopening has been recorded yet."}</p>;
  return (
    <div ref={scrollRef} className={directoryLayout ? "advisor-plans-table-wrap directory-scrollbar" : "coordinator-table-scroll"}
      role={directoryLayout ? "group" : undefined} aria-label={directoryLayout ? "Schedule history table" : undefined}
      tabIndex={directoryLayout ? 0 : undefined}>
      <table className={directoryLayout
        ? "advisor-plans-table advisor-directory-table advising-table schedule-history-table"
        : `group-table advising-table coordinator-table schedule-history-table${compact ? " is-compact" : ""}`}>
        <thead>
          <tr>
            {!directoryLayout && <th scope="col">{compact ? "Date" : "Date and time"}</th>}
            {showStudent ? <th scope="col">Student</th> : null}
            <th scope="col">Action</th>
            <th scope="col">Schedule version</th>
            <th scope="col">Staff member</th>
            {directoryLayout && <th scope="col">Date and time</th>}
            {!compact && <th scope="col">Reopening reason</th>}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className={onSelect ? "schedule-history-interactive-row" : undefined}
              tabIndex={onSelect ? 0 : undefined} aria-label={onSelect ? `View ${ACTION_LABELS[entry.action] || entry.action} schedule version ${entry.scheduleVersion} details` : undefined}
              onClick={onSelect ? (event) => {
                if (window.getSelection()?.toString()) return;
                event.currentTarget.focus();
                onSelect(entry);
              } : undefined}
              onKeyDown={onSelect ? (event) => {
                if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  onSelect(entry);
                }
              } : undefined}>
              {!directoryLayout && <HistoryDateCell entry={entry} compact={compact} />}
              {showStudent ? (
                <td>
                  <span className="cell-primary mono">{entry.studentId}</span>
                  <span className="cell-secondary">{entry.studentName}</span>
                </td>
              ) : null}
              <td>
                <span className={`status-badge schedule-history-${entry.action.toLowerCase()}`}>
                  {ACTION_LABELS[entry.action] || entry.action}
                </span>
              </td>
              <td>Version {entry.scheduleVersion}</td>
              <td>
                <span className="cell-primary">{entry.staff.fullName}</span>
                {!compact && <><span className="cell-secondary">{entry.staff.email}</span>
                <span className="cell-secondary">{ROLE_LABELS[entry.staff.role] || entry.staff.role}</span></>}
              </td>
              {directoryLayout && <HistoryDateCell entry={entry} />}
              {!compact && <td className="schedule-history-reason">
                {entry.action === "REOPENED" ? entry.reopeningReason : <span className="cell-muted">Not applicable</span>}
              </td>}
            </tr>
          ))}
          {directoryLayout && (
            <tr className="advisor-plans-grid-fill" aria-hidden="true">
              {showStudent && <td />}<td /><td /><td /><td /><td />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function HistoryDateCell({ entry, compact = false }) {
  return (
    <td className="cell-nowrap">
      {compact ? (entry.occurredAt ? new Date(entry.occurredAt).toLocaleDateString("en-US") : "—") : formatDate(entry.occurredAt)}
      {!compact && entry.academicTerm ? <span className="cell-secondary">{entry.academicTerm}</span> : null}
    </td>
  );
}
