const ACTION_LABELS = { PROCESSED: "Processed", REOPENED: "Reopened" };
const ROLE_LABELS = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", ADMINISTRATOR: "Administrator" };
const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

// Requirement 123: each recorded entry shows the student ID, action, schedule
// version, staff member's full name, GUC email and role, date and time, and the
// reopening reason when applicable. Entries are read-only.
export default function ScheduleHistoryTable({ entries, showStudent = true, emptyText }) {
  if (!entries.length) return <p className="admin-hint">{emptyText || "No schedule processing or reopening has been recorded yet."}</p>;
  return (
    <div className="coordinator-table-scroll">
      <table className="group-table advising-table coordinator-table schedule-history-table">
        <thead>
          <tr>
            <th>Date and time</th>
            {showStudent ? <th>Student</th> : null}
            <th>Action</th>
            <th>Schedule version</th>
            <th>Staff member</th>
            <th>Reopening reason</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className="cell-nowrap">
                {formatDate(entry.occurredAt)}
                {entry.academicTerm ? <span className="cell-secondary">{entry.academicTerm}</span> : null}
              </td>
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
                <span className="cell-secondary">{entry.staff.email}</span>
                <span className="cell-secondary">{ROLE_LABELS[entry.staff.role] || entry.staff.role}</span>
              </td>
              <td className="schedule-history-reason">
                {entry.action === "REOPENED" ? entry.reopeningReason : <span className="cell-muted">Not applicable</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
