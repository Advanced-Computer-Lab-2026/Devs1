import { useCallback, useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { listCoordinatorStudents } from "../api/coordinatorApi";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";

// Requirement 6: display every GUC student with a workflow status derived from recorded actions.
// Requirement 7: search by student ID, full name, or GUC email.
// Requirement 8: filter by the supported student and workflow attributes.
export default function CoordinatorStudentsPage() {
  const [filters, setFilters] = useState({
    search: "",
    studentType: "",
    advisor: "",
    major: "",
    currentSemester: "",
    academicStanding: "",
    workflowStatus: "",
    blockingStep: "",
    accountStatus: "",
  });
  const [students, setStudents] = useState([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const params = Object.fromEntries(
        Object.entries(filters).filter(([, value]) => value !== "")
      );
      const response = await listCoordinatorStudents(params);
      setStudents(response.data.students);
      setMessage("");
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to load students."));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const updateFilter = (event) => {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const workflowStatusOptions = [
    "Not Started",
    "Draft",
    "Ready for Student Review",
    "Change Request Pending",
    "Pending Approval",
    "Awaiting Payment Choice",
    "Deferred to Next Installment",
    "Ready to Process",
    "Processed",
    "Reopened",
    "Schedule Assigned",
    "Swap Request Open",
    "Swap Completed",
    "Swap Withdrawn",
    "Swap Expired",
  ];

  return (
    <AppPageShell
      eyebrow="COORDINATOR WORKSPACE"
      title="Student directory."
      description="Review each student's current scheduling workflow, search by identity, and filter the student list."
      backTo="/home"
      backLabel="Home"
      wide
    >
      {message ? <p className="feedback" role="status">{message}</p> : null}

      <section className="admin-panel coordinator-filters" aria-label="Student search and filters">
        {/* Requirement 7: search by student ID, full name, or GUC email. */}
        <label className="coordinator-search">
          Search students
          <input
            name="search"
            value={filters.search}
            onChange={updateFilter}
            placeholder="Student ID, name, or GUC email"
          />
        </label>

        {/* Requirement 8: filter by type, advisor, major, semester, standing, workflow, blocker, or account status. */}
        <label>
          Student type
          <select name="studentType" value={filters.studentType} onChange={updateFilter}>
            <option value="">All types</option>
            <option value="NORMAL">Normal</option>
            <option value="ADVISING">Advising</option>
          </select>
        </label>
        <label>
          Assigned advisor
          <input
            name="advisor"
            value={filters.advisor}
            onChange={updateFilter}
            placeholder="Name or GUC email"
          />
        </label>
        <label>
          Major
          <select name="major" value={filters.major} onChange={updateFilter}>
            <option value="">All majors</option>
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </select>
        </label>
        <label>
          Semester
          <select name="currentSemester" value={filters.currentSemester} onChange={updateFilter}>
            <option value="">All semesters</option>
            {Array.from({ length: 10 }, (_, index) => (
              <option key={index + 1} value={index + 1}>{index + 1}</option>
            ))}
          </select>
        </label>
        <label>
          Academic standing
          <select name="academicStanding" value={filters.academicStanding} onChange={updateFilter}>
            <option value="">All standings</option>
            <option value="GOOD_ACADEMIC_STANDING">Good standing</option>
            <option value="PROBATION">Probation</option>
          </select>
        </label>
        <label>
          Workflow status
          <select name="workflowStatus" value={filters.workflowStatus} onChange={updateFilter}>
            <option value="">All workflow statuses</option>
            {workflowStatusOptions.map((status) => <option key={status}>{status}</option>)}
          </select>
        </label>
        <label>
          Blocking step
          <input
            name="blockingStep"
            value={filters.blockingStep}
            onChange={updateFilter}
            placeholder="Search blocking action"
          />
        </label>
        <label>
          Account status
          <select name="accountStatus" value={filters.accountStatus} onChange={updateFilter}>
            <option value="">All account statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </label>
      </section>

      <section className="admin-panel table-panel coordinator-table-panel">
        <div className="directory-summary">
          <h2>GUC students</h2>
          <span>{loading ? "Loading…" : `${students.length} students`}</span>
        </div>
        {loading ? (
          <p className="admin-hint">Loading students…</p>
        ) : students.length === 0 ? (
          <p className="admin-hint">No students match these search and filter values.</p>
        ) : (
          <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Type / major</th>
                  <th>Semester / standing</th>
                  <th>Advisor</th>
                  <th>Workflow status</th>
                  <th>Blocking step</th>
                  <th>Last update</th>
                  <th>Account</th>
                </tr>
              </thead>
              <tbody>
                {students.map((student) => (
                  <tr key={student.id}>
                    <td>
                      <span className="cell-primary">{student.fullName}</span>
                      <span className="cell-secondary mono">{student.studentId}</span>
                      <span className="cell-secondary">{student.email}</span>
                    </td>
                    <td>
                      {student.studentType}
                      <span className="cell-secondary">{student.major}</span>
                    </td>
                    <td>
                      {student.currentSemester}
                      <span className="cell-secondary">{student.academicStanding.replaceAll("_", " ")}</span>
                    </td>
                    <td>
                      {student.advisor ? (
                        <>
                          <span className="cell-primary">{student.advisor.fullName}</span>
                          <span className="cell-secondary">{student.advisor.email}</span>
                        </>
                      ) : (
                        <span className="cell-muted">Not assigned</span>
                      )}
                    </td>
                    <td>
                      <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                        {student.workflow.label}
                      </span>
                    </td>
                    <td>
                      {student.workflow.blockingStep || <span className="cell-muted">Nothing blocking</span>}
                    </td>
                    <td className="cell-nowrap">
                      {student.lastUpdatedAt ? new Date(student.lastUpdatedAt).toLocaleString() : "—"}
                    </td>
                    <td>{student.accountStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppPageShell>
  );
}
