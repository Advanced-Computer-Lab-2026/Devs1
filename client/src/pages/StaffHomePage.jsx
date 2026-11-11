import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listCoordinatorStudents } from "../api/coordinatorApi";
import { listAdvisingStudents } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { useAuth } from "../context/useAuth";
import WorkspaceWelcome, { WorkspaceQuickAccess } from "../components/WorkspaceWelcome";
import UiIcon from "../components/UiIcon";
import useOverviewRowLimit from "../components/useOverviewRowLimit";

const coordinatorLinks = [
  { label: "Pending work", to: "/coordinator/pending-work", icon: "requests" },
  { label: "Extra-hours requests", to: "/coordinator/extra-hours-requests", icon: "wallet" },
  { label: "Slot-change requests", to: "/advising/slot-change-requests", icon: "calendar" },
  { label: "Graduation plans", to: "/coordinator/graduation-plans", icon: "book" },
  { label: "Advisor membership", to: "/coordinator/advisors", icon: "users" },
];
const advisorLinks = [
  { label: "My assigned students", to: "/advising/students?advisor=me", icon: "users" },
  { label: "Slot-change requests", to: "/advising/slot-change-requests", icon: "calendar" },
  { label: "Graduation plans", to: "/advising/graduation-plans", icon: "book" },
];

function WorkflowStages({ rows, role, coordinator, filterOptions }) {
  const disclosure = useRef(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 650px), (max-height: 680px)");
    const adapt = () => { if (disclosure.current) disclosure.current.open = !media.matches; };
    adapt();
    media.addEventListener("change", adapt);
    return () => media.removeEventListener("change", adapt);
  }, []);
  const groups = new Map();
  for (const student of rows) {
    const status = student.workflow?.status || "";
    const label = student.workflow?.label || "Status unavailable";
    const key = status || label;
    const group = groups.get(key) || { status, label, count: 0, awaiting: 0 };
    group.count += 1;
    if (student.workflow?.waitingOn === role) group.awaiting += 1;
    groups.set(key, group);
  }
  const ordered = [...groups.values()].sort((a, b) => b.awaiting - a.awaiting || b.count - a.count || a.label.localeCompare(b.label));
  const others = ordered.slice(3).reduce((total, group) => total + group.count, 0);
  const supported = filterOptions?.scheduleStatuses?.map(option => option.value) || [];
  const destination = status => {
    const params = new URLSearchParams(coordinator ? {} : { advisor: "me" });
    if (status && (coordinator || supported.includes(status))) params.set(coordinator ? "workflowStatus" : "scheduleStatus", status);
    const query = params.toString();
    return `${coordinator ? "/coordinator/students" : "/advising/students"}${query ? `?${query}` : ""}`;
  };
  return <details className="staff-workflow-stages admin-overview-panel" ref={disclosure} open>
    <summary><h2>Workflow stages</h2>{others > 0 ? <span className="staff-workflow-other" aria-label={`${others} student${others === 1 ? "" : "s"} in other stages`}>{others} other</span> : null}<UiIcon name="chevron" size={14} /></summary>
    <ul>{ordered.slice(0, 3).map(group => <li key={group.status || group.label}>
      <Link to={destination(group.status)} className={group.awaiting ? "is-awaiting-role" : undefined}
        aria-label={`${group.label}: ${group.count} student${group.count === 1 ? "" : "s"}`}>
        <span>{group.label}</span><strong>{group.count}</strong><UiIcon name="chevron" size={14} />
      </Link>
    </li>)}</ul>
  </details>;
}

// An everyday overview. Full directories keep their search, filters and actions.
export default function StaffHomePage() {
  const { user } = useAuth();
  const coordinator = user.role === "COORDINATOR";
  const directory = coordinator ? "/coordinator/students" : "/advising/students";
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const table = useRef(null);
  const overview = useRef(null);
  const key = `${user.id}:${user.role}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    const request = coordinator ? listCoordinatorStudents({}) : listAdvisingStudents({ advisor: "me" });
    request.then(({ data }) => {
      if (!Array.isArray(data.students)) throw new Error("Student records are unavailable. Please try again.");
      if (!cancelled) setResult({ key, rows: data.students, filterOptions: data.filterOptions });
    }).catch(error => {
      if (!cancelled) setResult({ key, error: getApiErrorMessage(error, "Unable to load student records.") });
    });
    return () => { cancelled = true; };
  }, [coordinator, key]);
  const loading = result?.key !== key;
  const rows = !loading ? result?.rows || [] : [];
  const rowLimit = useOverviewRowLimit({ containerRef: overview, tableRef: table, recordCount: rows.length, enabled: !loading });
  const waiting = rows.filter(student => student.workflow?.waitingOn === user.role).length;
  const recent = [...rows].sort((a, b) => Number(b.workflow?.waitingOn === user.role) - Number(a.workflow?.waitingOn === user.role)
    || a.studentId.localeCompare(b.studentId)).slice(0, rowLimit);
  return <main ref={overview} className="admin-overview role-home-overview">
    <WorkspaceWelcome label={coordinator ? "Coordination" : "Academic advising"}
      title={coordinator ? "Your coordination workspace" : "Your advising workspace"}
      greeting={`Welcome back${user.fullName ? `, ${user.fullName}` : ""}`} />
    <div className="role-workspace-columns">
      <div className="staff-home-support">
        <WorkspaceQuickAccess links={coordinator ? coordinatorLinks : advisorLinks} />
        {!loading && !result.error && rows.length > 0 ? <WorkflowStages rows={rows} role={user.role} coordinator={coordinator} filterOptions={result.filterOptions} /> : null}
      </div>
      <section className="admin-overview-panel role-workspace-primary" aria-labelledby="staff-home-students" aria-busy={loading}>
        <div className="admin-overview-section-heading"><h2 id="staff-home-students">{coordinator ? "Student workflow" : "My advising students"}</h2>
          <Link className="admin-overview-section-link" to={directory}>{coordinator ? "All students" : "All advising students"}<UiIcon name="arrow" size={16} /></Link>
        </div>
        {!loading && !result.error && <div className="admin-overview-counts"><span><strong>{rows.length}</strong> {coordinator ? "students" : "assigned to you"}</span><span><strong>{waiting}</strong> awaiting your role</span><span>Showing {recent.length} of {rows.length} · action needed first</span></div>}
        {loading ? <p className="admin-overview-state" role="status">Loading student workflow…</p>
          : result.error ? <div className="admin-overview-state is-error" role="alert"><p>{result.error}</p><button className="secondary-button" type="button" onClick={() => setAttempt(value => value + 1)}>Retry students</button></div>
            : recent.length ? <div className="admin-overview-table-scroll" tabIndex={0} role="region" aria-labelledby="staff-home-students">
              <table ref={table} className="admin-overview-table staff-home-table"><caption className="visually-hidden">Student workflow overview. Your role's next actions appear first.</caption>
                <thead><tr><th scope="col">Student</th><th scope="col">Next step</th><th scope="col" className="admin-overview-action">Record</th></tr></thead>
                <tbody>{recent.map(student => <tr key={student.id}>
                  <th scope="row"><strong title={student.fullName}>{student.fullName}</strong><span className="admin-overview-cell-note">{student.studentId} · {student.major} · Semester {student.currentSemester}</span></th>
                  <td><strong title={student.workflow?.label}>{student.workflow?.label || "Status unavailable"}</strong><span className="admin-overview-cell-note" title={student.workflow?.blockingStep}>{student.workflow?.blockingStep || "No pending step"}</span></td>
                  <td className="admin-overview-action"><Link to={!coordinator || student.studentType === "ADVISING" ? `/advising/students/${encodeURIComponent(student.studentId)}` : `${directory}?search=${encodeURIComponent(student.studentId)}`} aria-label={`Open ${student.fullName}'s student record`}>Open<UiIcon name="chevron" size={16} /></Link></td>
                </tr>)}</tbody>
              </table>
            </div> : <div className="admin-overview-state"><h3>{coordinator ? "No students available" : "No advising students assigned yet"}</h3><p>Student workflow will appear here when records are available.</p></div>}
      </section>
    </div>
  </main>;
}
