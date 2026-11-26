import TableSearch from "../components/TableSearch";
import { SkeletonRows } from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listAdvisingStudents } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import { formatDateTime, formatRelative, seasonLabel } from "./advisingFormat";
import "./coordinator.css";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";

const WAITING_ON_LABELS = {
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  STUDENT: "Student",
};

// The search and filters live in the page address, so the advising details page
// (requirement 53) can link back to exactly the same results.
const FILTER_KEYS = ["advisor", "major", "advisingReason", "scheduleStatus", "pendingRequestType"];
const SEARCH_DELAY_MS = 300;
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
function AdvisingStudentsDirectory() {
  const { user } = useAuth();
  const isCoordinator = user?.role === "COORDINATOR";
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchText, setSearchText] = useState(searchParams.get("search") || "");
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [summaryOpen, setSummaryOpen] = useState(true);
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
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(students, queryString, () => tableScrollRef.current?.scrollTo({ top: 0 }));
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

      <div className="coordinator-filter-actions">
        <button className="secondary-button action-text-button" type="button" onClick={clearFilters} disabled={!hasFilters}>
          Clear filters
        </button>
      </div>
    </>
  );

  const studentCount = loading
    ? "Loading…"
    : hasFilters
      ? `Showing ${students.length} of ${result?.total ?? 0} students`
      : `${students.length} students`;

  const emptyMessage = loading && !result
    ? "Please wait while the student list loads."
    : hasFilters
      ? "No advising students match this search and these filters."
      : "There are no active advising students yet.";
  const errorMessage = message ? <p className="feedback feedback-error" role="alert">{message}</p> : null;
  const table = (
    <table className={`advisor-plans-table advisor-directory-table advising-table${loading ? " is-refreshing" : ""}`}>
      <caption className="visually-hidden">Advising students</caption>
      <thead>
        <tr>
          {COLUMNS.map((column) => (
            <th key={column} scope="col">{column}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {loading && students.length === 0 ? <SkeletonRows columns={COLUMNS.length} /> : null}
        {!loading && students.length === 0 && !message && (
          <tr><td className="advisor-plans-empty-cell" colSpan={COLUMNS.length}>{emptyMessage}</td></tr>
        )}
        {paging.visibleRows.map((student) => {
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
                <Link className="advisor-plan-action" to={detailsLink} state={{ from: location.search }}>
                  Open details
                </Link>
                <Link
                  className="advisor-plan-action"
                  to={`/advising/students/${student.studentId}/academic-history`}
                >
                  Academic history
                </Link>
                {student.schedule &&
                ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
                  <Link
                    className="advisor-plan-action"
                    to={`/advising/students/${student.studentId}/schedule`}
                  >
                    Schedule
                  </Link>
                ) : null}
              </td>
            </tr>
          );
        })}
        <tr className="advisor-plans-grid-fill" aria-hidden="true">
          {COLUMNS.map((column) => <td key={column} />)}
        </tr>
      </tbody>
    </table>
  );

  const summaryToggle = isCoordinator && summaryTiles ? (
    <button className="coordinator-directory-summary-toggle" type="button" aria-expanded={summaryOpen}
      aria-controls="coordinator-directory-summary" onClick={() => setSummaryOpen((open) => !open)}>
      Summary
      <svg className="coordinator-summary-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m5 5 14 14M9 19h10V9" />
      </svg>
    </button>
  ) : null;

  const headerSummary = summaryToggle ? (
    <div className="coordinator-directory-summary-cards" id="coordinator-directory-summary" aria-hidden={!summaryOpen}>
      <div className="coordinator-directory-summary-clip">
        <div className="coordinator-directory-summary-content">{summaryTiles}</div>
      </div>
    </div>
  ) : null;

  return (
    <AdvisingDirectoryLayout filters={filters} onResetFilters={clearFilters}
        headerSearch={<TableSearch label="Search students"><input
          type="search"
          value={searchText}
          onChange={handleSearchChange}
          placeholder="Student ID (e.g. 61-10004), full name or GUC email"
        /></TableSearch>} busy={loading} headerLeading={summaryToggle} headerSummary={headerSummary}
      headerStudentCount={isCoordinator ? studentCount : null}>
      {!isCoordinator && summaryTiles && (
        <details className="advisor-directory-summary" open>
          <summary>Summary</summary>
          {summaryTiles}
        </details>
      )}
      {errorMessage}
      {loading && <p className="skeleton-status" role="status">Loading advising students...</p>}
      <div ref={tableScrollRef} className="advisor-plans-table-wrap" role="group" aria-label="Advising students table" tabIndex={0}>
        {table}
      </div>
      <DirectoryPagination pagination={paging} label="Advising student pages" noun="students" loading={loading} />
    </AdvisingDirectoryLayout>
  );
}

// Preserve existing bookmarks while keeping coordinators in their unified directory.
export default function AdvisingStudentsPage() {
  const { user } = useAuth();
  const location = useLocation();
  return user?.role === "COORDINATOR"
    ? <Navigate to={`/coordinator/students${location.search}`} replace />
    : <AdvisingStudentsDirectory />;
}
