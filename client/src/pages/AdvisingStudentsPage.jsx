import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listAdvisingStudents } from "../api/advisingApi";
import AppPageShell from "./AppPageShell";
import { seasonLabel } from "./advisingFormat";
import FilterPanel from "../components/FilterPanel";
import "./coordinator.css";
import "./studentWorkflow.css";

const WAITING_ON_LABELS = {
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  STUDENT: "Student",
};

// The search and filters live in the page address, so the advising details page
// (requirement 53) can link back to exactly the same results.
const FILTER_LABELS = {
  advisor: "Advisor", major: "Major", advisingReason: "Advising reason",
  scheduleStatus: "Schedule status", pendingRequestType: "Pending request",
};
const FILTER_KEYS = Object.keys(FILTER_LABELS);
const SEARCH_DELAY_MS = 300;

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
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchDraft, setSearchDraft] = useState({ locationKey: location.key, value: searchParams.get("search") || "" });
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");
  const [completedQuery, setCompletedQuery] = useState(null);
  const searchTimer = useRef(null);
  const requestSerial = useRef(0);

  const queryString = searchParams.toString();
  // A draft belongs to one address. Back/forward navigation immediately shows
  // that address's search value, without a stale draft being written over it.
  // Discard it on navigation so revisiting an older history key cannot revive it.
  if (searchDraft.locationKey !== location.key) {
    setSearchDraft({ locationKey: location.key, value: searchParams.get("search") || "" });
  }
  const searchText = searchDraft.locationKey === location.key
    ? searchDraft.value : searchParams.get("search") || "";
  const loading = completedQuery !== queryString;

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
        if (requestSerial.current === serial) setCompletedQuery(queryString);
      });
    return () => { requestSerial.current += 1; };
  }, [queryString]);

  useEffect(() => () => clearTimeout(searchTimer.current), [location.key]);

  const updateParam = (key, value) => {
    // Start from the address as it is right now, not from the render this
    // function came from: the delayed search update runs from an older render
    // and would otherwise overwrite a filter chosen in the meantime.
    const next = new URLSearchParams(window.location.search);
    const previous = next.toString();
    clearTimeout(searchTimer.current);
    // A filter selection also commits pending typing, so closing the debounce
    // on this navigation does not silently discard the user's search.
    const search = key === "search" ? value : searchText.trim();
    if (search) next.set("search", search);
    else next.delete("search");
    if (value) next.set(key, value);
    else next.delete(key);
    if (next.toString() === previous) return;
    requestSerial.current += 1;
    setSearchParams(next, { replace: true });
  };

  const handleSearchChange = (event) => {
    const value = event.target.value;
    setSearchDraft({ locationKey: location.key, value });
    clearTimeout(searchTimer.current);
    const address = `${window.location.pathname}${window.location.search}`;
    searchTimer.current = setTimeout(() => {
      if (`${window.location.pathname}${window.location.search}` !== address) return;
      updateParam("search", value.trim());
    }, SEARCH_DELAY_MS);
  };

  const clearFilters = () => {
    if (!FILTER_KEYS.some((key) => searchParams.get(key))) return;
    clearTimeout(searchTimer.current);
    requestSerial.current += 1;
    const search = searchText.trim();
    setSearchParams(search ? { search } : {}, { replace: true });
  };

  const active = readParams(searchParams);
  const hasFilters = Object.keys(active).length > 0;
  const students = result?.students || [];
  const options = result?.filterOptions;
  const me = options?.advisors.find((advisor) => advisor.isMe);
  const academicTerm = result?.academicTerm;
  const summary = result?.summary;
  const activeFilters = FILTER_KEYS.filter((key) => active[key]);
  const filterValueLabel = (key) => {
    const value = active[key];
    if (key === "major") return value.toUpperCase();
    if (key === "advisor") {
      if (value === "me") return "My assigned students";
      if (value === "unassigned") return "Not assigned";
      return options?.advisors.find((advisor) => advisor.id === value)?.fullName || "Selected advisor";
    }
    if (key === "pendingRequestType" && value === "NONE") return "No pending requests";
    const optionGroups = {
      advisingReason: options?.advisingReasons,
      scheduleStatus: options?.scheduleStatuses,
      pendingRequestType: options?.pendingRequestTypes,
    };
    return optionGroups[key]?.find((option) => option.value === value)?.label
      || value.replaceAll("_", " ").toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  };

  return (
    <AppPageShell
      eyebrow="ADVISING"
      title="Advising students"
      description="Find an advising student and continue their schedule. Filter to your assigned students when you want to focus on your own caseload."
      backTo="/home"
      backLabel="Home"
      wide
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}

      {summary ? <div className="directory-context-line"><span>{result.total} advising students</span><span>{summary.assignedToMe} assigned to you</span><span>{summary.waitingOnStep} awaiting a step</span>{academicTerm ? <span>{seasonLabel(academicTerm.season)} {academicTerm.academicYear}</span> : null}</div> : null}

      <div className="directory-search-toolbar" aria-label="Search and filter advising students">
        <label className="coordinator-search">
          Search students
          <input
            type="search"
            value={searchText}
            onChange={handleSearchChange}
            placeholder="Student ID, name or email"
          />
        </label>
        <FilterPanel activeCount={activeFilters.length} onReset={clearFilters}>
        <div className="coordinator-filters">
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

        </div>
        </FilterPanel>
      </div>
      {activeFilters.length ? <div className="directory-active-filters" aria-label="Applied filters"><span>Filtered by</span>{activeFilters.map((key) => <button key={key} type="button" onClick={() => updateParam(key, "")} aria-label={`Remove ${FILTER_LABELS[key]} filter`}>{FILTER_LABELS[key]}: {filterValueLabel(key)} <span aria-hidden="true">×</span></button>)}</div> : null}

      <section className="admin-panel table-panel coordinator-table-panel">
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

        {loading && !result ? (
          <p className="admin-hint loading-indicator">Loading advising students...</p>
        ) : students.length === 0 ? (
          <p className="admin-hint">
            {hasFilters
              ? "No advising students match this search and these filters."
              : "There are no active advising students yet."}
          </p>
        ) : (
          <div className="coordinator-table-scroll">
            <table className={`group-table advising-table${loading ? " is-refreshing" : ""}`}>
              <caption className="visually-hidden">Advising students</caption>
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Major</th>
                  <th scope="col">Assigned advisor</th>
                  <th scope="col">Workflow status</th>
                  <th scope="col"><span className="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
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
                          </>
                        ) : (
                          <span className="cell-muted">Not assigned</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                          {student.workflow.label}
                        </span>
                        {student.workflow.blockingStep ? (
                          <>
                            <span className="cell-secondary waiting-on">
                              Waiting on {WAITING_ON_LABELS[student.workflow.waitingOn] || "—"}
                            </span>
                          </>
                        ) : null}
                      </td>
                      <td className="cell-action">
                        <Link className="text-link" to={detailsLink} state={{ from: location.search }}>
                          Details <span aria-hidden="true">→</span>
                        </Link>
                        {student.schedule &&
                        ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
                          <Link
                            className="text-link"
                            to={`/advising/students/${student.studentId}/schedule`}
                          >
                            Schedule <span aria-hidden="true">→</span>
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppPageShell>
  );
}
