import ContentSkeleton, { SkeletonLine, SkeletonRows } from "../components/ContentSkeleton";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getPendingWorkDashboard } from "../api/coordinatorApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DashboardMenu from "./DashboardMenu";
import { getPendingWorkMetrics, pendingWorkWaitingOn } from "./pendingWorkMetrics";
import "./advising.css";
import "./coordinator.css";
import "./directoryScrollbar.css";

const GROUPINGS = [
  { key: "none", label: "No grouping" },
  { key: "studentType", groupsKey: "byStudentType", label: "Student type" },
  { key: "requestType", groupsKey: "byRequestType", label: "Request type" },
  { key: "advisor", groupsKey: "byAdvisor", label: "Advisor" },
];
const formatDate = (value) => (value ? new Date(value).toLocaleString("en-US", { hour12: true }) : "—");

const studentLink = (student) => (student.studentType === "ADVISING"
  ? `/advising/students/${encodeURIComponent(student.studentId)}`
  : `/coordinator/students/${encodeURIComponent(student.studentId)}/schedule`);

function StudentCell({ student }) {
  const location = useLocation();
  return (
    <>
      <Link className="cell-primary text-link" to={studentLink(student)} state={{ pendingWorkSearch: location.search }}>{student.fullName}</Link>
      <span className="cell-secondary mono">{student.studentId}</span>
    </>
  );
}

function StudentRow({ student, children }) {
  const navigate = useNavigate();
  const location = useLocation();
  if (!student) return <tr>{children}</tr>;
  return (
    <tr className="pending-work-student-row" tabIndex={0} aria-label={`View ${student.fullName}'s details`}
      onClick={(event) => {
        if (event.target.closest("a, button, input, select, textarea") || window.getSelection()?.toString()) return;
        navigate(studentLink(student), { state: { pendingWorkSearch: location.search } });
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          navigate(studentLink(student), { state: { pendingWorkSearch: location.search } });
        }
      }}>
      {children}
    </tr>
  );
}

function StatusCell({ workflow }) {
  return (
    <>
      <span className="pending-work-chip" data-status={workflow.label}>{workflow.label}</span>
      <span className="cell-secondary">{workflow.blockingStep || "Nothing blocking"}</span>
    </>
  );
}

function StudentTable({ students, showAdvisor, paginated = false, loading = false }) {
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(students, "pending-work-students", () => tableScrollRef.current?.scrollTo({ top: 0 }));
  if (!loading && !students.length) return <p className="admin-hint">No students in this group.</p>;
  return (
    <>
      <div className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Student workflow table" aria-busy={loading} tabIndex={0} ref={tableScrollRef}>
        {loading && <span className="skeleton-status" role="status">Loading pending work…</span>}
        <table className="advisor-plans-table advisor-directory-table advising-table">
          <thead>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Student type</th>
              {showAdvisor ? <th scope="col">Advisor</th> : null}
              <th scope="col" className="pending-work-workflow-column">Workflow status and blocking step</th>
              <th scope="col">Requests awaiting action</th>
              <th scope="col">Last update</th>
            </tr>
          </thead>
          <tbody>
            {loading && <SkeletonRows columns={showAdvisor ? 6 : 5} matchTable secondaryColumns={[0, showAdvisor ? 3 : 2]} />}
            {(paginated ? paging.visibleRows : students).map((student) => (
              <StudentRow key={student.id} student={student}>
                <td><StudentCell student={student} /></td>
                <td>{student.studentType === "ADVISING" ? "Advising" : "Normal"}</td>
                {showAdvisor ? (
                  <td>{student.advisor ? student.advisor.fullName : <span className="cell-muted">{student.studentType === "ADVISING" ? "Not assigned" : "—"}</span>}</td>
                ) : null}
                <td><StatusCell workflow={student.workflow} /></td>
                <td>
                  {student.requestsAwaitingAction.length ? (
                    <ul className="pending-work-requests">
                      {student.requestsAwaitingAction.map((item) => (
                        <li key={item.type}>
                          {item.label} × {item.count}
                          <span className="cell-secondary">Waiting on {pendingWorkWaitingOn[item.waitingOn] || item.waitingOn}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <span className="cell-muted">None</span>}
                </td>
                <td className="cell-nowrap">{formatDate(student.lastUpdatedAt)}</td>
              </StudentRow>
            ))}
          </tbody>
        </table>
      </div>
      {paginated ? <DirectoryPagination arrows pagination={paging} label="Student workflow pages" noun="students" /> : null}
    </>
  );
}

function SummaryArrow() {
  return (
    <svg className="coordinator-summary-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 5 14 14M9 19h10V9" />
    </svg>
  );
}

function GroupSummaryDisclosure({ children }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="pending-work-group-summary">
      <button className="coordinator-directory-summary-toggle" type="button" aria-expanded={open}
        aria-controls={panelId} onClick={() => setOpen((expanded) => !expanded)}>
        Summary <SummaryArrow />
      </button>
      <div className="pending-work-group-summary-panel" id={panelId} inert={!open}>
        <div className="pending-work-group-summary-clip">
          <div className="pending-work-group-summary-content">{children}</div>
        </div>
      </div>
    </div>
  );
}

function GroupSummary({ group }) {
  const statuses = Object.entries(group.statusCounts);

  return (
    <GroupSummaryDisclosure>
      <dl className="pending-work-summary-metrics">
        <div><dt>Students</dt><dd>{group.studentCount}</dd></div>
        <div><dt>With pending work</dt><dd>{group.withPendingWork}</dd></div>
        <div><dt>Requests awaiting action</dt><dd>{group.requestsAwaitingAction}</dd></div>
      </dl>
      {statuses.length ? (
        <ul className="pending-work-status-counts">
          {statuses.map(([label, count]) => (
            <li key={label} className="pending-work-chip" data-status={label}>{label}: {count}</li>
          ))}
        </ul>
      ) : null}
    </GroupSummaryDisclosure>
  );
}

function RequestGroupSummary({ group, studentById }) {
  const workflowStatusCounts = new Map();

  for (const request of group.requests) {
    const label = studentById.get(request.studentRowId)?.workflow.label;
    if (label) workflowStatusCounts.set(label, (workflowStatusCounts.get(label) ?? 0) + 1);
  }

  return (
    <GroupSummaryDisclosure>
      <dl className="pending-work-summary-metrics">
        <div><dt>Requests</dt><dd>{group.count}</dd></div>
        <div>
          <dt>Status</dt>
          <dd className="pending-work-summary-status">
            {group.awaitingAction ? `Waiting on ${pendingWorkWaitingOn[group.waitingOn] || group.waitingOn}` : "Completed, no action needed"}
          </dd>
        </div>
      </dl>
      {workflowStatusCounts.size > 0 ? (
        <ul className="pending-work-status-counts" aria-label="Workflow statuses">
          {[...workflowStatusCounts].map(([label, count]) => (
            <li key={label} className="pending-work-chip" data-status={label}>{label}: {count}</li>
          ))}
        </ul>
      ) : null}
    </GroupSummaryDisclosure>
  );
}

// Requirement 122: every student's derived workflow status, blocking step and
// requests awaiting action, ungrouped or grouped by student type, request type
// or Advisor (D123).
// Read-only: statuses come from recorded actions and cannot be edited here.
export default function PendingWorkDashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const grouping = GROUPINGS.find((item) => item.key === searchParams.get("groupBy")) ?? GROUPINGS[0];
  const groupBy = grouping.key;
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getPendingWorkDashboard()
      .then((response) => { if (!cancelled) setState({ reload, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ reload, data: null,
          message: getApiErrorMessage(error, "Unable to load the pending-work dashboard.") });
      });
    return () => { cancelled = true; };
  }, [reload]);

  const data = state?.data;
  const loading = !state || state.reload !== reload;
  const groups = data?.groups[grouping.groupsKey] ?? [];
  const tableParam = searchParams.get("table");
  const selectedTable = groups.some((group) => group.key === tableParam) ? tableParam : "";
  const visibleGroups = selectedTable ? groups.filter((group) => group.key === selectedTable) : groups;
  const studentById = useMemo(() => new Map((data?.students || []).map((student) => [student.id, student])), [data]);
  const membersOf = (group) => group.studentIds.map((id) => studentById.get(id)).filter(Boolean);
  const setGroupBy = (key) => {
    const next = new URLSearchParams(searchParams);
    if (key === groupBy) return;
    next.set("groupBy", key);
    next.delete("table");
    setSearchParams(next, { replace: true });
  };

  const setTable = (key) => {
    const next = new URLSearchParams(searchParams);
    if (key) next.set("table", key);
    else next.delete("table");
    setSearchParams(next, { replace: true });
  };

  const summaryToggle = data || loading ? (
    <button className="coordinator-directory-summary-toggle" type="button" aria-expanded={summaryOpen}
      aria-controls="pending-work-summary" onClick={() => setSummaryOpen((open) => !open)}>
      Summary
      <SummaryArrow />
    </button>
  ) : null;

  const summary = data || loading ? (
    <div className="coordinator-directory-summary-cards" id="pending-work-summary" aria-hidden={!summaryOpen}>
      <div className="coordinator-directory-summary-clip">
        <div className="coordinator-directory-summary-content">
          <section className="stat-row" aria-label="Pending work summary">
            {getPendingWorkMetrics(data?.summary || { studentCount: 0, withPendingWork: 0, requestsAwaitingAction: 0, waitingOn: {} }).map(([label, value]) => (
              <div className="stat-tile" key={label}>
                <p className="detail-label">{label}</p>
                <p className="detail-value">{data ? value : <SkeletonLine width="35px" />}</p>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  ) : null;

  const dashboardTimestamp = data ? `Updated ${formatDate(data.generatedAt)}` : null;

  return (
    <AdvisingDirectoryLayout title="Pending Work" busy={loading} headerLeading={summaryToggle}
      headerSummary={summary} headerStudentCount={dashboardTimestamp}
      headerAction={(
        <div className="pending-work-header-actions">
          <div className="pending-work-table-controls" role="group" aria-label="Table controls">
            <DashboardMenu label="Grouping" options={GROUPINGS} selected={groupBy} onSelect={setGroupBy} />
            <DashboardMenu label="Show Tables" options={[{ key: "", label: "All tables" }, ...groups]}
              selected={selectedTable} onSelect={setTable} disabled={groupBy === "none"} />
          </div>
          <button type="button" className="page-back-button coordinator-filter-toggle"
            aria-label="Refresh" title="Refresh" onClick={() => setReload((value) => value + 1)} disabled={loading}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 5v5h-5M4 19v-5h5m-4.2-4A7.5 7.5 0 0 1 18 7l2 3M4 14l2 3a7.5 7.5 0 0 0 13.2-3" />
            </svg>
          </button>
        </div>
      )}
    >
      {loading && data ? <ContentSkeleton refreshing label="Refreshing pending work..." /> : null}
      {loading && !data ? <div className="pending-work-content directory-scrollbar pending-work-ungrouped">
        <section className="pending-work-group" aria-label="All students">
          <StudentTable students={[]} showAdvisor paginated loading />
        </section>
      </div> : null}
      {state && !data ? (
        <div className="admin-panel">
          <p className="feedback feedback-error" role="alert">{state.message}</p>
          <button type="button" className="secondary-button action-text-button" onClick={() => setReload((value) => value + 1)}>Retry</button>
        </div>
      ) : null}

      {data ? (
        <div className={`pending-work-content directory-scrollbar${groupBy === "none" ? " pending-work-ungrouped" : ""}`}>
          {groupBy === "none" ? (
            <section className="pending-work-group" aria-label="All students">
              <StudentTable students={data.students} showAdvisor paginated />
            </section>
          ) : null}

          {groupBy === "studentType" ? visibleGroups.map((group) => {
            const students = membersOf(group);
            return (
              <section key={group.key} className="pending-work-group" aria-label={group.label}>
                <h3 className="pending-work-group-title">{group.label}</h3>
                {students.length > 0 ? <GroupSummary group={group} /> : null}
                <StudentTable students={students} showAdvisor={group.key === "ADVISING"} />
              </section>
            );
          }) : null}

          {groupBy === "advisor" ? (
            <>
              <p className="admin-hint">Advisors are assigned to advising students only.</p>
              {!groups.length ? <p className="admin-hint">There are no advising students.</p> : null}
              {visibleGroups.map((group) => {
                const students = membersOf(group);
                return (
                  <section key={group.key} className="pending-work-group" aria-label={group.label}>
                    <h3 className="pending-work-group-title">{group.label}</h3>
                    {group.advisor ? <p className="cell-secondary">{group.advisor.email}</p> : null}
                    {students.length > 0 ? <GroupSummary group={group} /> : null}
                    <StudentTable students={students} showAdvisor={false} />
                  </section>
                );
              })}
            </>
          ) : null}

          {groupBy === "requestType" ? visibleGroups.map((group) => (
            <section key={group.key} className="pending-work-group" aria-label={group.label}>
              <h3 className="pending-work-group-title">{group.label}</h3>
              {group.requests.length > 0 ? <RequestGroupSummary group={group} studentById={studentById} /> : null}
              {group.requests.length ? (
                <div className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Request details table" tabIndex={0}>
                  <table className="advisor-plans-table advisor-directory-table advising-table">
                    <thead>
                      <tr><th scope="col">Student</th><th scope="col">Request</th><th scope="col">{group.awaitingAction ? "Submitted" : "Completed"}</th><th scope="col" className="pending-work-workflow-column">Workflow status and blocking step</th></tr>
                    </thead>
                    <tbody>
                      {group.requests.map((item) => {
                        const student = studentById.get(item.studentRowId);
                        return (
                          <StudentRow key={item.id} student={student}>
                            <td>{student ? <StudentCell student={student} /> : "—"}</td>
                            <td>{item.detail}</td>
                            <td className="cell-nowrap">{formatDate(item.date)}</td>
                            <td>{student ? <StatusCell workflow={student.workflow} /> : "—"}</td>
                          </StudentRow>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : <p className="admin-hint">None.</p>}
            </section>
          )) : null}
        </div>
      ) : null}
    </AdvisingDirectoryLayout>
  );
}
