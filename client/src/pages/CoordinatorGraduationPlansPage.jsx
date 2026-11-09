import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listCoordinatorGraduationPlans } from "../api/coordinatorApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import { formatDateTime, formatRelative } from "./advisingFormat";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";

const EMPTY_FILTERS = { search: "", status: "", advisor: "", submittedFrom: "", submittedTo: "" };

export default function CoordinatorGraduationPlansPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [data, setData] = useState({ plans: [], advisors: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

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
          setMessage(getApiErrorMessage(error, "Unable to load submitted graduation plans."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, filters.search ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [filters]);

  const updateFilter = (event) => setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));

  return <div className="advisor-graduation-plans-page coordinator-graduation-plans-page">
    <AppPageShell
      eyebrow="COORDINATOR WORKSPACE"
      title="Graduation plans."
      backTo="/home"
      backLabel="Home"
      wide
    >
      <section className="directory-search-toolbar" aria-label="Graduation plan filters">
        <label>Search student ID, Advisor name or GUC email
          <input name="search" type="search" value={filters.search} onChange={updateFilter} placeholder="Search submitted plans" maxLength={100} />
        </label>
        <FilterPanel activeCount={Object.entries(filters).filter(([key, value]) => key !== "search" && value).length}
          onReset={() => setFilters({ ...EMPTY_FILTERS, search: filters.search })}>
        <div className="filter-row">
        <label>Advisor
          <select name="advisor" value={filters.advisor} onChange={updateFilter}>
            <option value="">All Advisors</option>
            {data.advisors.map((advisor) => <option value={advisor.id} key={advisor.id}>{advisor.name} · {advisor.email}</option>)}
          </select>
        </label>
        <label>Status
          <select name="status" value={filters.status} onChange={updateFilter}>
            <option value="">All statuses</option>
            <option value="SUBMITTED">Pending decision</option>
            <option value="ACCEPTED">Accepted</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </label>
        <label>Submitted from<input type="date" name="submittedFrom" value={filters.submittedFrom} onChange={updateFilter} max={filters.submittedTo || undefined} /></label>
        <label>Submitted to<input type="date" name="submittedTo" value={filters.submittedTo} onChange={updateFilter} min={filters.submittedFrom || undefined} /></label>
        </div>
        </FilterPanel>
      </section>

      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      <section className="admin-panel advisor-plans-panel coordinator-submitted-panel" aria-labelledby="coordinator-submitted-heading" aria-busy={loading}>
        <header className="advisor-plans-panel-heading">
          <div><h2 id="coordinator-submitted-heading">Submitted plans</h2><p>View plans and open a submitted plan to decide it</p></div>
          <span className="advisor-plans-count">{data.total}</span>
        </header>
        {loading ? <p className="admin-hint loading-indicator">Loading submitted plans…</p> : null}
        {!loading && !data.plans.length ? <p className="advisor-plans-empty">No submitted plans match these filters.</p> : null}
        {!loading && data.plans.length ? <div className="advisor-plans-table-wrap">
          <table className="advisor-plans-table coordinator-graduation-table">
            <thead><tr><th scope="col">Student ID</th><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Submitted</th><th scope="col">Action</th></tr></thead>
            <tbody>{data.plans.map((plan) => <tr key={plan.id}>
              <td className="advisor-plans-id">{plan.studentId}</td>
              <td><strong className="advisor-plans-name">{plan.studentName}</strong></td>
              <td><strong className="coordinator-plan-advisor-name">{plan.advisor.name}</strong><small>{plan.advisor.email}</small></td>
              <td className="advisor-plans-date" title={plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}>{plan.submittedAt ? formatRelative(plan.submittedAt) : "—"}</td>
              <td><Link className="advisor-plan-view-button" to={`/coordinator/graduation-plans/${encodeURIComponent(plan.id)}`}>View</Link></td>
            </tr>)}</tbody>
          </table>
        </div> : null}
      </section>
    </AppPageShell>
  </div>;
}
