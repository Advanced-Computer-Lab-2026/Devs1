import CoordinatorNavigationRow from "../components/CoordinatorNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import DatePicker from "../components/DatePicker";
import "./adminFilters.css";
import TableSearch from "../components/TableSearch";
import { formatDateDDMMYYYY, formatTime } from "../utils/timeFormat";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { listSlotChangeRequests, getSlotChangeErrorMessage } from "../api/slotChangeApi";
import { useAuth } from "../context/useAuth";
import { AdvisorNavigationRow } from "../components/AdvisorNavigationIsland";
import SlotComparison from "./SlotComparison";
import { SkeletonRows } from "../components/ContentSkeleton";
import SlotChangeRequestDetails from "./SlotChangeRequestDetails";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import "./coordinator.css";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./slotChangeRequests.css";

const statusStyles = {
  PENDING: "is-pending",
  APPROVED: "is-accepted",
  REJECTED: "is-rejected",
};

export default function SlotChangeRequestsPage() {
  const { user } = useAuth();
  const island = useAdvisorNavigation();
  const showCoordinatorIsland = user?.role === "COORDINATOR" && island?.enabled;
  const isCoordinator = user?.role === "COORDINATOR" || user?.role === "ADMINISTRATOR";

  const [searchParams, setSearchParams] = useSearchParams();
  const searchParam = searchParams.get("search") || "";
  const statusParam = searchParams.get("status") || "";
  const advisorParam = searchParams.get("advisor") || "";
  const courseParam = searchParams.get("course") || "";
  const submissionDateParam = searchParams.get("submissionDate") || "";
  // Requirement 46: the request opened from the results, kept with the filters.
  const selectedRequestId = searchParams.get("request") || "";
  const [dateResetKey, setDateResetKey] = useState(0);
  const [listReload, setListReload] = useState(0);

  const [searchText, setSearchText] = useState(searchParam);
  const [requests, setRequests] = useState([]);
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(requests, JSON.stringify([searchParam, statusParam, advisorParam, courseParam, submissionDateParam]), () => tableScrollRef.current?.scrollTo({ top: 0 }));
  const [filterOptions, setFilterOptions] = useState({
    advisors: [],
    courses: [],
    statuses: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comparisonId, setComparisonId] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterToggleRef = useRef(null);
  const filterCloseRef = useRef(null);
  const canCompare = ["ADVISOR", "COORDINATOR"].includes(user?.role);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchText(searchParam), 0);
    return () => window.clearTimeout(timer);
  }, [searchParam]);

  useEffect(() => {
    let cancelled = false;

    const params = {};
    if (searchParam.trim()) params.search = searchParam.trim();
    if (statusParam.trim()) params.status = statusParam.trim();
    if (advisorParam.trim()) params.advisor = advisorParam.trim();
    if (courseParam.trim()) params.course = courseParam.trim();
    if (submissionDateParam.trim()) params.submissionDate = submissionDateParam.trim();

    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      listSlotChangeRequests(params)
        .then((res) => {
          if (!cancelled) {
            setRequests(res.data.requests || []);
            if (res.data.filterOptions) setFilterOptions(res.data.filterOptions);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(getSlotChangeErrorMessage(err, "Failed to load slot-change requests."));
            setLoading(false);
          }
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchParam, statusParam, advisorParam, courseParam, submissionDateParam, listReload]);

  const updateParam = (key, value) => {
    const newParams = new URLSearchParams(searchParams);
    if (value && String(value).trim()) {
      newParams.set(key, String(value).trim());
    } else {
      newParams.delete(key);
    }
    setSearchParams(newParams);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    updateParam("search", searchText);
  };

  const handleClearSearch = () => {
    setSearchText("");
    updateParam("search", "");
  };

  const handleResetAllFilters = () => {
    setDateResetKey((key) => key + 1);
    setSearchText("");
    setSearchParams(new URLSearchParams());
  };

  const openDetails = (requestId) => {
    setComparisonId(null);
    updateParam("request", requestId);
  };
  const closeDetails = () => updateParam("request", "");

  const hasActiveFilters = Boolean(
    searchParam || statusParam || advisorParam || courseParam || submissionDateParam
  );

  const columns = [
    "Student", "Advisor", "Course", "Component", "Current Slot", "Preference Note", "Status", "Submitted",
    ...(canCompare ? ["Comparison", "Details"] : []),
  ];

  const toggleFilters = (open) => {
    setFiltersOpen(open);
    window.requestAnimationFrame(() => {
      (open ? filterCloseRef : filterToggleRef).current?.focus();
    });
  };

  return (
    <main className={`catalogue-filter-workspace advisor-plans-workspace coordinator-graduation-plans-page coordinator-plan-list-page slot-requests-page${showCoordinatorIsland ? " advisor-island-page coordinator-island-page" : user?.role === "ADVISOR" ? " advisor-island-page" : ""}`}>
      <div className="advisor-plans-board">
        <div className={`coordinator-plan-list-layout${filtersOpen ? " is-filters-open" : ""}`}>
          <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="slot-requests-heading">
            <header className={`advisor-plan-block-heading${showCoordinatorIsland ? " coordinator-island-directory-header" : user?.role === "ADVISOR" ? " advisor-island-directory-header" : ""}`}>
              {showCoordinatorIsland ? <CoordinatorNavigationRow /> : user?.role === "ADVISOR" ? <AdvisorNavigationRow /> : <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <Link className="page-back-button" to="/home"><span aria-hidden="true">←</span>Home</Link>
                </div>
              </div>}
              <div className="slot-requests-title-row table-search-heading">
                <h2 id="slot-requests-heading">Slot-Change Requests</h2><TableSearch label="Search slot-change requests" onSubmit={handleSearchSubmit} onClear={handleClearSearch}><input id="slot-requests-search" type="search" aria-label="Search by student ID, name, or course code" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search requests" /></TableSearch>
                {user?.role !== "ADVISOR" && !loading && !error && (
                  <small className="slot-requests-count">{requests.length} {requests.length === 1 ? "request" : "requests"}</small>
                )}
              </div>
              {!filtersOpen && (
                <div className="advisor-plans-home-slot coordinator-filter-slot">
                  <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                    <button
                      ref={filterToggleRef}
                      className="page-back-button coordinator-filter-toggle"
                      type="button"
                      aria-label="Open filters"
                      aria-controls="slot-requests-filters"
                      aria-expanded={filtersOpen}
                      title="Open filters"
                      onClick={() => toggleFilters(true)}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />
                      </svg>
                    </button>
                  </div>
                </div>
              )}
            </header>

            <div className="advisor-plan-block-body coordinator-plan-list">
              <div className="slot-requests-summary">
                {/* <p>Review and manage student slot-change requests.</p> */}
              </div>
              {loading && <p className="skeleton-status" role="status">Loading slot-change requests...</p>}
              {error && <p className="feedback feedback-error" role="alert">{error}</p>}
              <div ref={tableScrollRef} className="advisor-plans-table-wrap" role="group" aria-label="Slot-change requests table" tabIndex={0} aria-busy={loading}>
                <table className="advisor-plans-table slot-requests-table" aria-labelledby="slot-requests-heading">
                  <thead>
                    <tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
                  </thead>
                  <tbody>
                    {loading && !requests.length ? <SkeletonRows columns={columns.length} /> : requests.length === 0 ? (
                      <tr>
                        <td className="advisor-plans-empty-cell" colSpan={columns.length}>
                          No slot-change requests found matching your query or filters.
                          {!loading && hasActiveFilters && (
                            <button type="button" className="advisor-plan-action slot-requests-reset action-text-button" onClick={handleResetAllFilters}>
                              Reset all filters
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : paging.visibleRows.map((request) => (
                      <tr key={request.id} className={request.id === selectedRequestId ? "is-selected" : undefined} aria-selected={request.id === selectedRequestId}>
                        <td>
                          <strong className="advisor-plans-name">{request.student.fullName}</strong>
                          <small><span className="advisor-plans-id">{request.student.studentId}</span> · {request.student.major} · Sem {request.student.currentSemester}</small>
                        </td>
                        <td>
                          {request.assignedAdvisor ? (
                            <>
                              <strong className="advisor-plans-name">{request.assignedAdvisor.fullName}</strong>
                              {request.assignedAdvisor.email ? <small>{request.assignedAdvisor.email}</small> : null}
                            </>
                          ) : (
                            <span className="slot-requests-muted">Unassigned</span>
                          )}
                        </td>
                        <td>
                          <strong>{request.course.code}</strong>
                          <small>{request.course.name}</small>
                        </td>
                        <td>{request.componentType}</td>
                        <td>
                          <strong>Group {request.currentSlot.groupNumber || "—"} ({request.currentSlot.day})</strong>
                          <small>{formatTime(request.currentSlot.startTime)}–{formatTime(request.currentSlot.endTime)} · Room {request.currentSlot.room}</small>
                        </td>
                        <td>
                          <div className="slot-requests-note" title={request.preferenceNote}>{request.preferenceNote || "No preference note"}</div>
                          {request.responseNote && <small>Staff response: {request.responseNote}</small>}
                        </td>
                        <td><span className={`advisor-plan-status ${statusStyles[request.status] || "is-default"}`}>{request.status}</span></td>
                        <td className="advisor-plans-date">{formatDateDDMMYYYY(request.submittedAt)}</td>
                        {canCompare && (
                          <td>
                            <button type="button" className="advisor-plan-action" aria-haspopup="dialog" onClick={() => setComparisonId(request.id)}
                              aria-label={`Compare alternatives for ${request.student.studentId} ${request.course.code} ${request.componentType}`}>
                              Compare alternatives
                            </button>
                          </td>
                        )}
                        {canCompare && (
                          <td>
                            <button type="button" className="advisor-plan-action" onClick={() => openDetails(request.id)}
                              aria-label={`Open details for ${request.student.studentId} ${request.course.code} ${request.componentType} request`}>
                              {request.status === "PENDING" ? "Review" : "View details"}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    <tr className="advisor-plans-grid-fill" aria-hidden="true">{columns.map((column) => <td key={column} />)}</tr>
                  </tbody>
                </table>
              </div>
              <DirectoryPagination pagination={paging} label="Slot-change request pages" noun="requests" loading={loading} />
            </div>
          </section>

          <aside id="slot-requests-filters" className="advisor-plan-block coordinator-filters-card" aria-labelledby="slot-requests-filters-heading" hidden={!filtersOpen}>
            <header className="advisor-plan-block-heading coordinator-filters-heading">
              <h2 id="slot-requests-filters-heading">Filters</h2><button type="button" className="admin-filter-reset" aria-label="Reset filters" title="Reset filters" onClick={() => handleResetAllFilters()}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" /></svg>
    </button>
              <button ref={filterCloseRef} className="coordinator-filter-close" type="button" aria-label="Close filters" title="Close filters" onClick={() => toggleFilters(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </header>
            <div className="advisor-plan-block-body coordinator-graduation-filters">


              <fieldset className="slot-requests-status-filters">
                <legend>Status</legend>
                {["", "PENDING", "APPROVED", "REJECTED", "WITHDRAWN"].map((status) => (
                  <button key={status} type="button" className="advisor-plan-action" aria-pressed={statusParam === status} onClick={() => updateParam("status", status)}>
                    {status || "All statuses"}
                  </button>
                ))}
              </fieldset>

              {isCoordinator && (
                <label htmlFor="filter-advisor">Advisor
                  <select id="filter-advisor" value={advisorParam} onChange={(event) => updateParam("advisor", event.target.value)}>
                    <option value="">All Advisors</option>
                    {filterOptions.advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
                  </select>
                </label>
              )}
              <label htmlFor="filter-course">Course
                <select id="filter-course" value={courseParam} onChange={(event) => updateParam("course", event.target.value)}>
                  <option value="">All Courses</option>
                  {filterOptions.courses.map((course) => <option key={course.id} value={course.code}>{course.code} - {course.name}</option>)}
                </select>
              </label>
              <label htmlFor="filter-date">Submitted on
                <DatePicker key={dateResetKey} label="Submitted on" id="filter-date" value={submissionDateParam} onChange={(event) => updateParam("submissionDate", event.target.value)} />
              </label>
              <div className="coordinator-filter-actions">
                <small>{requests.length} {requests.length === 1 ? "request" : "requests"}</small>
                {hasActiveFilters && <button type="button" className="secondary-button action-text-button" onClick={handleResetAllFilters}>Clear all filters</button>}
              </div>
            </div>
          </aside>
        </div>
        {comparisonId && <SlotComparison key={comparisonId} requestId={comparisonId} onClose={() => setComparisonId(null)} />}
        {canCompare && selectedRequestId && (
          <SlotChangeRequestDetails
            requestId={selectedRequestId}
            onClose={closeDetails}
            onDecided={() => setListReload((value) => value + 1)}
          />
        )}
      </div>
    </main>
  );
}
