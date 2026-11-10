import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listCoordinatorStudents } from "../api/coordinatorApi";
import { listAdvisingStudents } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { useAuth } from "../context/useAuth";
import WorkspaceWelcome, { WorkspaceQuickAccess } from "../components/WorkspaceWelcome";
import UiIcon from "../components/UiIcon";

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

// An everyday overview. Full directories keep their search, filters and actions.
export default function StaffHomePage() {
  const { user } = useAuth();
  const coordinator = user.role === "COORDINATOR";
  const directory = coordinator ? "/coordinator/students" : "/advising/students";
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [rowLimit, setRowLimit] = useState(3);
  const table = useRef(null);
  const overview = useRef(null);
  const key = `${user.id}:${user.role}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    const request = coordinator ? listCoordinatorStudents({}) : listAdvisingStudents({ advisor: "me" });
    request.then(({ data }) => {
      if (!Array.isArray(data.students)) throw new Error("Student records are unavailable. Please try again.");
      if (!cancelled) setResult({ key, rows: data.students });
    }).catch(error => {
      if (!cancelled) setResult({ key, error: getApiErrorMessage(error, "Unable to load student records.") });
    });
    return () => { cancelled = true; };
  }, [coordinator, key]);
  const loading = result?.key !== key;
  const rows = !loading ? result?.rows || [] : [];
  useEffect(() => {
    if (loading || !rows.length) return undefined;
    let cancelled = false;
    const measure = () => {
      const body = table.current?.tBodies[0];
      const row = body?.rows[0];
      if (cancelled || !row || !overview.current) return;
      const footerHeight = document.querySelector(".workspace-footer")?.getBoundingClientRect().height || 42;
      const outerPadding = parseFloat(getComputedStyle(document.querySelector(".app-root")).paddingBottom) || 0;
      const bottomPadding = parseFloat(getComputedStyle(overview.current).paddingBottom) || 0;
      const scroller = table.current.parentElement;
      const scrollbarHeight = scroller.offsetHeight - scroller.clientHeight;
      const remaining = innerHeight - (body.getBoundingClientRect().top + scrollY) - footerHeight - outerPadding - bottomPadding - scrollbarHeight - 4;
      const availableRows = Math.max(1, Math.min(12, Math.floor(remaining / row.getBoundingClientRect().height)));
      setRowLimit(current => current === availableRows ? current : availableRows);
    };
    const frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    if (overview.current) observer.observe(overview.current);
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);
    return () => { cancelled = true; cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [loading, rows.length]);
  const waiting = rows.filter(student => student.workflow?.waitingOn === user.role).length;
  const recent = [...rows].sort((a, b) => Number(b.workflow?.waitingOn === user.role) - Number(a.workflow?.waitingOn === user.role)
    || a.studentId.localeCompare(b.studentId)).slice(0, rowLimit);
  return <main ref={overview} className="admin-overview role-home-overview">
    <WorkspaceWelcome label={coordinator ? "Coordination" : "Academic advising"}
      title={coordinator ? "Your coordination workspace" : "Your advising workspace"}
      greeting={`Welcome back${user.fullName ? `, ${user.fullName}` : ""}`} />
    <div className="role-workspace-columns">
      <WorkspaceQuickAccess links={coordinator ? coordinatorLinks : advisorLinks} />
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
