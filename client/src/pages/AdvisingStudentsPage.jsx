import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listAdvisingStudents } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import { formatDateTime, formatRelative, seasonLabel } from "./advisingFormat";
import "./coordinator.css";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";

const WAITING_ON_LABELS = {
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  STUDENT: "Student",
};

// The search and filters live in the page address, so the advising details page
// (requirement 53) can link back to exactly the same results.
const FILTER_KEYS = ["advisor", "major", "advisingReason", "scheduleStatus", "pendingRequestType"];
const SEARCH_DELAY_MS = 300;
const DESCRIPTION = "All advising students, including those assigned to other Advisors. Workflow status is calculated from each student's schedule and pending requests for the current term. Search and filter the list, then open a student to see their advising details.";
const COLUMNS = ["Student", "Major", "Assigned advisor", "Workflow status", "Blocking step", "Last update", "Actions"];

const readParams = (searchParams) =>
  Object.fromEntries(
    ["search", ...FILTER_KEYS]
      .map((key) => [key, searchParams.get(key) || ""])
      .filter(([, value]) => value)
  );

// Requirement 50: every advising student, including those assigned to other
// Advisors, with their assigned Advisor, workflow status, blocking step and
// last update time.
// Requirement 51: search all advising students by student ID, full name or GUC email.
// Requirement 52: filter by Advisor ("My assigned students"), major, advising
// reason, schedule status and pending-request type; filters combine and clear.
// Requirement 53: open a student from the displayed results.
export default function AdvisingStudentsPage() {
  const { user } = useAuth();
  const isAdvisor = user?.role === "ADVISOR";
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchText, setSearchText] = useState(searchParams.get("search") || "");
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const searchTimer = useRef(null);
  const requestSerial = useRef(0);

  const queryString = searchParams.toString();

  useEffect(() => {
    const serial = requestSerial.current + 1;
    requestSerial.current = serial;

    listAdvisingStudents(readParams(new URLSearchParams(queryString)))
      .then((response) => {
        if (requestSerial.current !== serial) return;
        setResult(response.data);
        setMessage("");
      })
      .catch((error) => {
        if (requestSerial.current === serial) {
          setMessage(getApiErrorMessage(error, "Unable to load advising students."));
        }
      })
      .finally(() => {
        if (requestSerial.current === serial) setLoading(false);
      });
  }, [queryString]);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  const updateParam = (key, value) => {
    setLoading(true);
    // Start from the address as it is right now, not from the render this
    // function came from: the delayed search update runs from an older render
    // and would otherwise overwrite a filter chosen in the meantime.
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const handleSearchChange = (event) => {
    const value = event.target.value;
    setSearchText(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => updateParam("search", value.trim()), SEARCH_DELAY_MS);
  };

  const clearFilters = () => {
    clearTimeout(searchTimer.current);
    setSearchText("");
    setLoading(true);
    setSearchParams({}, { replace: true });
  };

  const active = readParams(searchParams);
  const hasFilters = Object.keys(active).length > 0;
  const students = result?.students || [];
  const options = result?.filterOptions;
  const me = options?.advisors.find((advisor) => advisor.isMe);
  const academicTerm = result?.academicTerm;
  const summary = result?.summary;

  const summaryTiles = summary ? (
    <div className="stat-row" aria-label="Summary">
      <div className="stat-tile">
        <p className="detail-label">Advising students</p>
        <p className="detail-value">{result.total}</p>
      </div>
      {summary.assignedToMe > 0 ? (
        <div className="stat-tile">
          <p className="detail-label">Assigned to me</p>
          <p className="detail-value">{summary.assignedToMe}</p>
        </div>
      ) : null}
      <div className="stat-tile">
        <p className="detail-label">Waiting on a step</p>
        <p className="detail-value">{summary.waitingOnStep}</p>
      </div>
      <div className="stat-tile">
        <p className="detail-label">Without an advisor</p>
        <p className="detail-value">{summary.withoutAdvisor}</p>
      </div>
      <div className="stat-tile">
        <p className="detail-label">Current term</p>
        <p className="detail-value">
          {academicTerm ? `${seasonLabel(academicTerm.season)} ${academicTerm.academicYear}` : "None"}
        </p>
      </div>
    </div>
  ) : null;

  const filters = (
    <>
      <label className="coordinator-search">
        Search students
        <input
          type="search"
          value={searchText}
          onChange={handleSearchChange}
          placeholder="Student ID (e.g. 61-10004), full name or GUC email"
        />
      </label>

      <label>
        Advisor
        <select value={active.advisor || ""} onChange={(event) => updateParam("advisor", event.target.value)}>
          <option value="">All advisors</option>
          {me ? <option value="me">My assigned students</option> : null}
          {options?.advisors
            .filter((advisor) => !advisor.isMe)
            .map((advisor) => (
              <option key={advisor.id} value={advisor.id}>
                {advisor.fullName}{advisor.removed ? " (removed from advising)" : ""}
              </option>
            ))}
          <option value="unassigned">Not assigned</option>
        </select>
      </label>

      <label>
        Major
        <select value={active.major || ""} onChange={(event) => updateParam("major", event.target.value)}>
          <option value="">All majors</option>
          <option value="CS">CS</option>
          <option value="DMET">DMET</option>
        </select>
      </label>

      <label>
        Advising reason
        <select
          value={active.advisingReason || ""}
          onChange={(event) => updateParam("advisingReason", event.target.value)}
        >
          <option value="">All reasons</option>
          {options?.advisingReasons.map((reason) => (
            <option key={reason.value} value={reason.value}>{reason.label}</option>
          ))}
        </select>
      </label>

      <label>
        Schedule status
        <select
          value={active.scheduleStatus || ""}
          onChange={(event) => updateParam("scheduleStatus", event.target.value)}
        >
          <option value="">All statuses</option>
          {options?.scheduleStatuses.map((status) => (
            <option key={status.value} value={status.value}>{status.label}</option>
          ))}
        </select>
      </label>

      <label>
        Pending request
        <select
          value={active.pendingRequestType || ""}
          onChange={(event) => updateParam("pendingRequestType", event.target.value)}
        >
          <option value="">Any or none</option>
          {options?.pendingRequestTypes.map((type) => (
            <option key={type.value} value={type.value}>{type.label}</option>
          ))}
          <option value="NONE">No pending requests</option>
        </select>
      </label>

      <div className={isAdvisor ? "coordinator-filter-actions" : "filter-clear"}>
        <button className="secondary-button" type="button" onClick={clearFilters} disabled={!hasFilters}>
          Clear filters
        </button>
      </div>
    </>
  );

  const resultsHeading = (
    <div className="directory-summary">
      <h2>
        {academicTerm
          ? `Workflow for ${seasonLabel(academicTerm.season)} ${academicTerm.academicYear}`
          : "Advising students"}
      </h2>
      <span>
        {loading
          ? "Loading…"
          : hasFilters
            ? `Showing ${students.length} of ${result?.total ?? 0} students`
            : `${students.length} students`}
      </span>
    </div>
  );

  const emptyMessage = loading && !result
    ? "Loading advising students..."
    : hasFilters
      ? "No advising students match this search and these filters."
      : "There are no active advising students yet.";
  const errorMessage = message ? <p className="feedback feedback-error" role="alert">{message}</p> : null;
  const table = (
    <table className={`${isAdvisor ? "advisor-plans-table advisor-directory-table" : "group-table"} advising-table${loading ? " is-refreshing" : ""}`}>
      <caption className="visually-hidden">Advising students</caption>
      <thead>
        <tr>
          {COLUMNS.map((column) => (
            <th key={column} scope="col">{column === "Actions" && !isAdvisor ? <span className="visually-hidden">{column}</span> : column}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {isAdvisor && students.length === 0 && !message && (
          <tr><td className="advisor-plans-empty-cell" colSpan={COLUMNS.length}>{emptyMessage}</td></tr>
        )}
        {students.map((student) => {
          const detailsLink = {
            pathname: `/advising/students/${student.studentId}`,
          };
          return (
            <tr key={student.id} className={student.isMyStudent ? "is-mine" : undefined}>
              <td>
                <Link className="cell-primary student-link" to={detailsLink} state={{ from: location.search }}>
                  {student.fullName}
                </Link>
                <span className="cell-secondary mono">{student.studentId}</span>
                <span className="cell-secondary">{student.email}</span>
              </td>
              <td className="cell-nowrap">
                <span className="cell-primary">{student.major}</span>
                <span className="cell-secondary">Semester {student.currentSemester}</span>
              </td>
              <td>
                {student.advisor ? (
                  <>
                    <span className="cell-primary">
                      {student.advisor.fullName}
                      {student.isMyStudent ? <span className="mine-badge">You</span> : null}
                    </span>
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
                {student.workflow.blockingStep ? (
                  <>
                    <span className="waiting-on">
                      Waiting on {WAITING_ON_LABELS[student.workflow.waitingOn] || "—"}
                    </span>
                    <span className="cell-secondary">{student.workflow.blockingStep}</span>
                  </>
                ) : (
                  <span className="cell-muted">Nothing blocking</span>
                )}
              </td>
              <td className="cell-nowrap">
                {student.lastUpdatedAt ? (
                  <time dateTime={student.lastUpdatedAt} title={formatDateTime(student.lastUpdatedAt)}>
                    <span className="cell-primary">{formatRelative(student.lastUpdatedAt)}</span>
                    <span className="cell-secondary">{formatDateTime(student.lastUpdatedAt)}</span>
                  </time>
                ) : (
                  <span className="cell-muted">—</span>
                )}
              </td>
              <td className="cell-action">
                <Link className={isAdvisor ? "advisor-plan-action" : "text-link"} to={detailsLink} state={{ from: location.search }}>
                  Open details <span aria-hidden="true">→</span>
                </Link>
                <Link
                  className={isAdvisor ? "advisor-plan-action" : "text-link"}
                  to={`/advising/students/${student.studentId}/academic-history`}
                >
                  Academic history <span aria-hidden="true">→</span>
                </Link>
                {student.schedule &&
                ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
                  <Link
                    className={isAdvisor ? "advisor-plan-action" : "text-link"}
                    to={`/advising/students/${student.studentId}/schedule`}
                  >
                    Schedule <span aria-hidden="true">→</span>
                  </Link>
                ) : null}
              </td>
            </tr>
          );
        })}
        {isAdvisor && (
          <tr className="advisor-plans-grid-fill" aria-hidden="true">
            {COLUMNS.map((column) => <td key={column} />)}
          </tr>
        )}
      </tbody>
    </table>
  );

  if (isAdvisor) {
    return (
      <AdvisorDirectoryLayout filters={filters} busy={loading}>
        <p className="advisor-directory-description">{DESCRIPTION}</p>
        {summaryTiles}
        {resultsHeading}
        {errorMessage}
        <div className="advisor-plans-table-wrap" role="group" aria-label="Advising students table" tabIndex={0}>
          {table}
        </div>
      </AdvisorDirectoryLayout>
    );
  }

  return (
    <AppPageShell eyebrow="ADVISING" title="Advising students." description={DESCRIPTION} backTo="/home" backLabel="Home" wide>
      {errorMessage}
      {summaryTiles}
      <section className="admin-panel coordinator-filters" aria-label="Search and filter advising students">
        {filters}
      </section>
      <section className="admin-panel table-panel coordinator-table-panel">
        {resultsHeading}
        {students.length === 0 ? (
          <p className={loading && !result ? "admin-hint loading-indicator" : "admin-hint"}>{emptyMessage}</p>
        ) : (
          <div className="coordinator-table-scroll">{table}</div>
        )}
      </section>
    </AppPageShell>
  );
}

function AdvisorDirectoryLayout({ filters, busy, children }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterToggleRef = useRef(null);
  const filterCloseRef = useRef(null);

  const toggleFilters = (open) => {
    setFiltersOpen(open);
    window.requestAnimationFrame(() => (open ? filterCloseRef : filterToggleRef).current?.focus());
  };

  return (
    <main className="advisor-plans-workspace coordinator-graduation-plans-page coordinator-plan-list-page advisor-directory-page">
      <div className="advisor-plans-board">
        <div className={`coordinator-plan-list-layout${filtersOpen ? " is-filters-open" : ""}`}>
          <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="advisor-directory-heading" aria-busy={busy}>
            <header className="advisor-plan-block-heading">
              <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <Link className="page-back-button" to="/home"><span aria-hidden="true">←</span>Home</Link>
                </div>
              </div>
              <h2 id="advisor-directory-heading">Advising Students</h2>
              {!filtersOpen && (
                <div className="advisor-plans-home-slot coordinator-filter-slot">
                  <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                    <button ref={filterToggleRef} className="page-back-button coordinator-filter-toggle" type="button"
                      aria-label="Open filters" title="Open filters" aria-controls="advisor-directory-filters"
                      aria-expanded={filtersOpen} onClick={() => toggleFilters(true)}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />
                      </svg>
                    </button>
                  </div>
                </div>
              )}
            </header>
            <div className="advisor-plan-block-body coordinator-plan-list">{children}</div>
          </section>
          <aside id="advisor-directory-filters" className="advisor-plan-block coordinator-filters-card" aria-labelledby="advisor-directory-filter-heading" hidden={!filtersOpen}>
            <header className="advisor-plan-block-heading coordinator-filters-heading">
              <h2 id="advisor-directory-filter-heading">Filters</h2>
              <button ref={filterCloseRef} className="coordinator-filter-close" type="button" aria-label="Close filters" title="Close filters" onClick={() => toggleFilters(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </header>
            <div className="advisor-plan-block-body coordinator-graduation-filters">{filters}</div>
          </aside>
        </div>
      </div>
    </main>
  );
}
