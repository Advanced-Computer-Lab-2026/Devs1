import CoordinatorNavigationRow from "../components/CoordinatorNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import DatePicker from "../components/DatePicker";
import { formatTimestamp as formatDate } from "../utils/dateFormat";
import "./adminFilters.css";
import TableSearch from "../components/TableSearch";
import ContentSkeleton, { SkeletonRows } from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listMandatoryCourseRemovalRequests } from "../api/coordinatorApi";
import MandatoryRemovalRequestDetails from "./MandatoryRemovalRequestDetails";
import "./coordinator.css";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";

const initialFilters = { search: "", advisor: "", status: "", submittedFrom: "", submittedTo: "" };
const STATUS_LABELS = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };

// Date inputs give local calendar days; send their full local-time range.
const startOfDay = (value) => new Date(`${value}T00:00:00`).toISOString();
const endOfDay = (value) => new Date(`${value}T23:59:59.999`).toISOString();

// Requirements 65-67: Coordinators list mandatory-course removal requests,
// search them by student ID, course code or Advisor name/GUC email, and filter
// them by Advisor, status and submission date. Requirement 68: selecting a
// result opens its details without losing the search or filters.
export default function CoordinatorMandatoryRemovalRequestsPage() {
  const showCoordinatorIsland = useAdvisorNavigation()?.enabled;
  const [dateResetKey, setDateResetKey] = useState(0);
  const [filters, setFilters] = useState(initialFilters);
  const [requests, setRequests] = useState([]);
  const [total, setTotal] = useState(0);
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const requestId = useRef(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterToggleRef = useRef(null);
  const filterCloseRef = useRef(null);

  const toggleFilters = (open) => {
    setFiltersOpen(open);
    window.requestAnimationFrame(() => {
      (open ? filterCloseRef : filterToggleRef).current?.focus();
    });
  };

  const invalidRange = Boolean(filters.submittedFrom && filters.submittedTo && filters.submittedTo < filters.submittedFrom);

  useEffect(() => {
    if (invalidRange) return undefined;
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = {
          ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
          ...(filters.advisor ? { advisor: filters.advisor } : {}),
          ...(filters.status ? { status: filters.status } : {}),
          ...(filters.submittedFrom ? { submittedFrom: startOfDay(filters.submittedFrom) } : {}),
          ...(filters.submittedTo ? { submittedTo: endOfDay(filters.submittedTo) } : {}),
        };
        const response = await listMandatoryCourseRemovalRequests(params);
        if (id === requestId.current) {
          setRequests(response.data.requests || []);
          setTotal(response.data.total || 0);
          setAdvisors(response.data.filterOptions?.advisors || []);
          setMessage("");
        }
      } catch (error) {
        if (id === requestId.current) {
          setMessage(getApiErrorMessage(error, "Unable to load mandatory-course removal requests."));
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, filters.search ? 250 : 0);

    return () => window.clearTimeout(timer);
  }, [filters, invalidRange, reloadKey]);

  const clearFilters = () => {
    setFilters(initialFilters);
    setDateResetKey((key) => key + 1);
  };
  const updateFilter = (event) => {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  return (
    <main className={`catalogue-filter-workspace advisor-plans-workspace coordinator-plan-list-page coordinator-removal-page${showCoordinatorIsland ? " advisor-island-page coordinator-island-page" : ""}`}>
      <div className="advisor-plans-board">
        <div className={`coordinator-plan-list-layout${filtersOpen ? " is-filters-open" : ""}`}>
          <aside id="coordinator-removal-filters" className="advisor-plan-block coordinator-filters-card" aria-labelledby="removal-filters-heading" hidden={!filtersOpen}>
            <header className="advisor-plan-block-heading coordinator-filters-heading">
              <h2 id="removal-filters-heading">Filters</h2><button type="button" className="admin-filter-reset" aria-label="Reset filters" title="Reset filters" onClick={clearFilters}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" /></svg>
    </button>
              <button ref={filterCloseRef} className="coordinator-filter-close" type="button" aria-label="Close filters" title="Close filters" onClick={() => toggleFilters(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </header>
            <div className="advisor-plan-block-body coordinator-graduation-filters">

              <label>
                Advisor
                <select name="advisor" value={filters.advisor} onChange={updateFilter}>
                  <option value="">All Advisors</option>
                  {advisors.map((advisor) => (
                    <option key={advisor.id} value={advisor.id}>{advisor.fullName} ({advisor.email})</option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select name="status" value={filters.status} onChange={updateFilter}>
                  <option value="">All statuses</option>
                  {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label>
                Submitted from
                <DatePicker key={dateResetKey} label="Submitted from" name="submittedFrom" value={filters.submittedFrom} onChange={updateFilter} />
              </label>
              <label>
                Submitted to
                <DatePicker key={dateResetKey} label="Submitted to" name="submittedTo" value={filters.submittedTo} min={filters.submittedFrom || undefined}
                  onChange={updateFilter} />
              </label>
              <div className="coordinator-filter-actions">
                <button className="secondary-button action-text-button" type="button" onClick={clearFilters}>Clear filters</button>
              </div>
            </div>
          </aside>
          <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="removal-requests-heading" aria-busy={loading}>
            <header className={`advisor-plan-block-heading${showCoordinatorIsland ? " coordinator-island-directory-header" : ""}`}>
              {showCoordinatorIsland ? <CoordinatorNavigationRow /> : <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <Link className="page-back-button" to="/home"><span aria-hidden="true">←</span>Home</Link>
                </div>
              </div>}
              <div className="coordinator-removal-heading-fill table-search-heading">
                <h1 id="removal-requests-heading">Mandatory-course removal requests.</h1><TableSearch label="Search removal requests"><input
                  name="search"
                  type="search"
                  value={filters.search}
                  onChange={updateFilter}
                  placeholder="Student ID, course code, Advisor name or GUC email"
                  maxLength={100}
                /></TableSearch>
              </div>
              {!filtersOpen ? <div className="advisor-plans-home-slot coordinator-filter-slot">
                <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                  <button ref={filterToggleRef} className="page-back-button coordinator-filter-toggle" type="button" aria-label="Open filters"
                    aria-expanded={filtersOpen} aria-controls="coordinator-removal-filters" title="Open filters" onClick={() => toggleFilters(true)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />
                    </svg>
                  </button>
                </div>
              </div> : null}
            </header>
            <div className="advisor-plan-block-body coordinator-plan-list">
              {invalidRange ? (
                <p className="feedback feedback-error" role="alert">The submission end date must not be before the start date.</p>
              ) : null}
              {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
              {loading && requests.length > 0 && <ContentSkeleton refreshing label="Refreshing course-removal requests..." />}
        {!loading && requests.length === 0 ? (
                <p className="admin-hint">
                  {total === 0 ? "No mandatory-course removal requests have been submitted." : "No removal requests match this search and these filters."}
                </p>
              ) : (
                <div className="advisor-plans-table-wrap" role="group" aria-label="Removal requests table" tabIndex={0}>
                  {(loading && !requests.length) && <span className="skeleton-status" role="status">Loading course-removal requests?</span>}
            <table className="advisor-plans-table coordinator-graduation-table removal-request-table" aria-labelledby="removal-requests-heading">
                    <thead>
                      <tr>
                        <th scope="col">Student</th>
                        <th scope="col">Course</th>
                        <th scope="col">Advisor</th>
                        <th scope="col">Reason</th>
                        <th scope="col">Status</th>
                        <th scope="col">Submitted</th>
                        <th scope="col">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading && !requests.length && <SkeletonRows columns={7} matchTable secondaryColumns={[0, 1, 2, 3]} />}
                      {requests.map((request) => (
                        <tr key={request.id} className={request.id === selectedId ? "is-selected" : undefined}>
                          <td>
                            {request.student ? (
                              <>
                                <Link className="cell-primary extra-hours-student-link" to={`/advising/students/${encodeURIComponent(request.student.studentId)}`}>
                                  {request.student.fullName}
                                </Link>
                                <span className="cell-secondary mono">{request.student.studentId}</span>
                              </>
                            ) : <span className="cell-muted">Student unavailable</span>}
                          </td>
                          <td>
                            {request.course ? (
                              <>
                                <span className="cell-primary mono">{request.course.code}</span>
                                <span className="cell-secondary">{request.course.name}</span>
                              </>
                            ) : <span className="cell-muted">Course unavailable</span>}
                          </td>
                          <td>
                            <span className="cell-primary">{request.advisor?.fullName || "Advisor unavailable"}</span>
                            {request.advisor?.email ? <span className="cell-secondary">{request.advisor.email}</span> : null}
                          </td>
                          <td className="removal-request-reason">
                            <span className="cell-primary">{request.reasonTypeLabel}</span>
                            <span className="cell-secondary">{request.reason}</span>
                          </td>
                          <td>
                            <span className={`status-badge removal-status-${request.status.toLowerCase()}`}>
                              {STATUS_LABELS[request.status] || request.status}
                            </span>
                            {request.status !== "PENDING" ? (
                              <>
                                {request.responseNote ? <span className="cell-secondary">{request.responseNote}</span> : null}
                                <span className="cell-secondary">
                                  {request.decidedBy ? `${request.decidedBy} · ` : ""}{formatDate(request.decidedAt)}
                                </span>
                              </>
                            ) : null}
                          </td>
                          <td className="cell-nowrap">{formatDate(request.submittedAt)}</td>
                          <td>
                            <button className="advisor-plan-view-button" type="button"
                              aria-label={`View details of the ${request.course?.code || "course"} removal request for ${request.student?.studentId || "this student"}`}
                              onClick={() => setSelectedId(request.id)}>
                              View details
                            </button>
                          </td>
                        </tr>
                      ))}
                      <tr className="advisor-plans-grid-fill" aria-hidden="true">
                        <td /><td /><td /><td /><td /><td /><td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
      {selectedId ? (
        <MandatoryRemovalRequestDetails requestId={selectedId} onClose={() => setSelectedId("")}
          onDecided={() => setReloadKey((value) => value + 1)} />
      ) : null}
    </main>
  );
}
