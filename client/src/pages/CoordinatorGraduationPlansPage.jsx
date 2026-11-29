import CoordinatorNavigationRow from "../components/CoordinatorNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import DatePicker from "../components/DatePicker";
import "./adminFilters.css";
import TableSearch from "../components/TableSearch";
import { SkeletonRows } from "../components/ContentSkeleton";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { listCoordinatorGraduationPlans } from "../api/coordinatorApi";
import { getApiErrorMessage } from "../api/authApi";
import { formatDateTime, formatRelative } from "./advisingFormat";
import LoadingIndicator from "../components/LoadingIndicator";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./paymentHistory.css";

const FILTER_NAMES = ["search", "advisor", "submittedFrom", "submittedTo"];
const COLUMNS = ["ID", "Name", "Advisor", "Advisor email", "Status", "Submitted", "Action"];
const STATUS_LABELS = {
  SUBMITTED: "Submitted",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  EXIT_EXAM_APPROVED: "Exit exam approved",
};

export default function CoordinatorGraduationPlansPage() {
  const showCoordinatorIsland = useAdvisorNavigation()?.enabled;
  const { search, state } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => Object.fromEntries(
    FILTER_NAMES.map((name) => [name, searchParams.get(name) || ""])
  ), [searchParams]);
  const [data, setData] = useState({ plans: [], advisors: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [activeTab, setActiveTab] = useState("submitted");
  const [dateResetKey, setDateResetKey] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterToggleRef = useRef(null);
  const filterCloseRef = useRef(null);

  const toggleFilters = (open) => {
    setFiltersOpen(open);
    window.requestAnimationFrame(() => {
      (open ? filterCloseRef : filterToggleRef).current?.focus();
    });
  };

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ""));
      try {
        const response = await listCoordinatorGraduationPlans(params);
        if (!cancelled) {
          setData(response.data);
          setMessage("");
        }
      } catch (error) {
        if (!cancelled) {
          setData((current) => ({ ...current, plans: [], total: 0 }));
          setMessage(getApiErrorMessage(error, "Unable to load graduation plans."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, filters.search ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [filters]);

  const updateFilter = (event) => {
    const { name, value } = event.target;
    const next = new URLSearchParams(searchParams);
    if (value) next.set(name, value);
    else next.delete(name);
    setSearchParams(next, { replace: true });
  };
  const clearFilters = () => {
    setSearchParams({}, { replace: true });
    setDateResetKey((key) => key + 1);
  };

  const submittedPlans = data.plans.filter((plan) => plan.status === "SUBMITTED");
  const decidedPlans = data.plans.filter((plan) => ["ACCEPTED", "REJECTED", "EXIT_EXAM_APPROVED"].includes(plan.status));
  const visiblePlans = activeTab === "submitted" ? submittedPlans : decidedPlans;
  const tabLabel = activeTab === "submitted" ? "Submitted plans" : "Accepted / rejected plans";

  return (
    <main className={`catalogue-filter-workspace advisor-plans-workspace coordinator-graduation-plans-page coordinator-plan-list-page${showCoordinatorIsland ? " advisor-island-page coordinator-island-page" : ""}`}>
      <div className="advisor-plans-board">
        {/* <h1 className="advisor-plans-title">Graduation Plans</h1> */}
        {state?.notice ? <p className="feedback feedback-success coordinator-plan-notice" role="status">{state.notice}</p> : null}
        <div className={`coordinator-plan-list-layout${filtersOpen ? " is-filters-open" : ""}`}>
          <aside id="coordinator-plan-filters" className="advisor-plan-block coordinator-filters-card" aria-labelledby="coordinator-filters-heading" hidden={!filtersOpen}>
            <header className="advisor-plan-block-heading coordinator-filters-heading">
              <h2 id="coordinator-filters-heading">Filters</h2><button type="button" className="admin-filter-reset" aria-label="Reset filters" title="Reset filters" onClick={clearFilters}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" /></svg>
    </button>
              <button ref={filterCloseRef} className="coordinator-filter-close" type="button" aria-label="Close filters" title="Close filters" onClick={() => toggleFilters(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </header>
            <div className="advisor-plan-block-body coordinator-graduation-filters">

              <label>Advisor
                <select name="advisor" value={filters.advisor} onChange={updateFilter}>
                  <option value="">All Advisors</option>
                  {data.advisors.map((advisor) => <option value={advisor.id} key={advisor.id}>{advisor.name}</option>)}
                </select>
              </label>
              <label>Submitted from<DatePicker key={dateResetKey} label="Submitted from" name="submittedFrom" value={filters.submittedFrom} onChange={updateFilter} max={filters.submittedTo || undefined} /></label>
              <label>Submitted to<DatePicker key={dateResetKey} label="Submitted to" name="submittedTo" value={filters.submittedTo} onChange={updateFilter} min={filters.submittedFrom || undefined} /></label>
              <div className="coordinator-filter-actions">
                <small>{data.total} {data.total === 1 ? "plan" : "plans"}</small>
                <button className="secondary-button action-text-button" type="button" onClick={clearFilters}>Clear filters</button>
              </div>
            </div>
          </aside>
          <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="coordinator-plans-heading" aria-busy={loading}>
            <header className={`advisor-plan-block-heading${showCoordinatorIsland ? " coordinator-island-directory-header" : ""}`}>
              {showCoordinatorIsland ? <CoordinatorNavigationRow /> : <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <Link className="page-back-button" to="/home"><span aria-hidden="true">←</span>Home</Link>
                </div>
              </div>}
              <div className="table-search-heading"><h2 id="coordinator-plans-heading">Graduation plans</h2><TableSearch label="Search graduation plans"><input name="search" type="search" aria-label="Search student ID, advisor name or GUC email" value={filters.search} onChange={updateFilter} placeholder="Search graduation plans" maxLength={100} /></TableSearch></div>
              {!filtersOpen ? <div className="advisor-plans-home-slot coordinator-filter-slot">
                <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                  <button
                    className="page-back-button coordinator-filter-toggle"
                    ref={filterToggleRef}
                    type="button"
                    aria-label="Open filters"
                    aria-expanded={filtersOpen}
                    aria-controls="coordinator-plan-filters"
                    title="Open filters"
                    onClick={() => toggleFilters(true)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />
                    </svg>
                  </button>
                </div>
              </div> : null}
            </header>
            <div className="advisor-plan-block-body coordinator-plan-list">
              <div className="payment-history-tabs coordinator-graduation-tabs" role="tablist" aria-label="Graduation plan status" onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? "submitted" : event.key === "End" ? "decided"
                  : activeTab === "submitted" ? "decided" : "submitted";
                setActiveTab(next);
                document.getElementById(`graduation-tab-${next}`)?.focus();
              }}>
                {[["submitted", "Submitted plans", submittedPlans.length], ["decided", "Accepted / rejected plans", decidedPlans.length]].map(([key, label, count]) => (
                  <button key={key} type="button" role="tab" id={`graduation-tab-${key}`} aria-selected={activeTab === key}
                    tabIndex={activeTab === key ? 0 : -1} aria-controls="coordinator-graduation-panel" className="secondary-button"
                    onClick={() => setActiveTab(key)}>
                    {label} ({count})
                  </button>
                ))}
              </div>
              {loading && !data.plans.length && <span className="skeleton-status" role="status">Loading graduation plans...</span>}
              {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
              {loading && data.plans.length > 0 && <LoadingIndicator>Refreshing graduation plans...</LoadingIndicator>}
              <div id="coordinator-graduation-panel" role="tabpanel" aria-labelledby={`graduation-tab-${activeTab}`} tabIndex={0} className="coordinator-graduation-panel">
              <div className="advisor-plans-table-wrap" role="group" aria-label={`${tabLabel} table`} tabIndex={0}>
                <table className="advisor-plans-table coordinator-graduation-table" aria-labelledby="coordinator-plans-heading">
                  <thead><tr>{COLUMNS.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
                  <tbody>
                    {visiblePlans.map((plan) => (
                      <tr key={plan.id}>
                        <td className="advisor-plans-id">{plan.studentId}</td>
                        <td className="coordinator-plan-student-name" title={plan.studentName}><strong>{plan.studentName}</strong></td>
                        <td><strong className="advisor-plans-name">{plan.advisor.name}</strong></td>
                        <td className="coordinator-plan-advisor-email" title={plan.advisor.email || undefined}>{plan.advisor.email || "—"}</td>
                        <td>{STATUS_LABELS[plan.status] || plan.status}</td>
                        <td className="advisor-plans-date" title={plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}>{plan.submittedAt ? formatRelative(plan.submittedAt) : "—"}</td>
                        <td><Link className="advisor-plan-view-button" to={{ pathname: encodeURIComponent(plan.id), search }} aria-label={`View plan for ${plan.studentName}`}>View</Link></td>
                      </tr>
                    ))}
                    {loading && !data.plans.length && <SkeletonRows columns={COLUMNS.length} />}
                    {!loading && !visiblePlans.length && !message ? (
                      <tr><td className="advisor-plans-empty-cell" colSpan={COLUMNS.length}>{activeTab === "submitted" ? "No submitted plans match these filters." : "No accepted or rejected plans match these filters."}</td></tr>
                    ) : null}
                    <tr className="advisor-plans-grid-fill" aria-hidden="true">{COLUMNS.map((column) => <td key={column} />)}</tr>
                  </tbody>
                </table>
              </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
