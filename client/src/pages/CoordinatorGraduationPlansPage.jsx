import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { listCoordinatorGraduationPlans } from "../api/coordinatorApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import { formatDateTime, formatRelative } from "./advisingFormat";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";

const EMPTY_FILTERS = { search: "", status: "", advisor: "", submittedFrom: "", submittedTo: "" };

export default function CoordinatorGraduationPlansPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.toString();
  const filters = useMemo(() => Object.fromEntries(Object.keys(EMPTY_FILTERS).map(key => [key, new URLSearchParams(query).get(key) || ""])), [query]);
  const [data, setData] = useState({ plans: [], advisors: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const debounceNextSearch = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const delay = debounceNextSearch.current ? 250 : 0;
    debounceNextSearch.current = false;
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
    }, delay);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [filters, attempt]);

  const updateFilter = (event) => {
    const next = new URLSearchParams(searchParams);
    if (event.target.value) next.set(event.target.name, event.target.value); else next.delete(event.target.name);
    if (next.toString() === query) return;
    debounceNextSearch.current = event.target.name === "search" && event.target.value !== "";
    setLoading(true);
    setMessage("");
    setSearchParams(next, { replace: true });
  };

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
          onReset={() => {
            const next = new URLSearchParams(filters.search ? { search: filters.search } : {});
            if (next.toString() === query) return;
            debounceNextSearch.current = false;
            setLoading(true); setMessage(""); setSearchParams(next, { replace: true });
          }}>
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

      {location.state?.message ? <p className="feedback feedback-success" role="status">{location.state.message}</p> : null}
      {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p><button className="secondary-button" type="button" onClick={() => { setLoading(true); setMessage(""); setAttempt(value => value + 1); }}>Retry submitted plans</button></div> : null}
      <section className="admin-panel advisor-plans-panel coordinator-submitted-panel" aria-labelledby="coordinator-submitted-heading" aria-busy={loading}>
        <header className="advisor-plans-panel-heading">
          <div><h2 id="coordinator-submitted-heading">Submitted plans</h2><p>View plans and open a submitted plan to decide it</p></div>
          <span className="advisor-plans-count">{data.total}</span>
        </header>
        {loading ? <p className="admin-hint loading-indicator">Loading submitted plans…</p> : null}
        {!loading && !message && !data.plans.length ? <p className="advisor-plans-empty">No submitted plans match these filters.</p> : null}
        {!loading && !message && data.plans.length ? <div className="advisor-plans-table-wrap">
          <table className="advisor-plans-table coordinator-graduation-table">
            <thead><tr><th scope="col">Student ID</th><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Submitted</th><th scope="col">Action</th></tr></thead>
            <tbody>{data.plans.map((plan) => <tr key={plan.id}>
              <td className="advisor-plans-id">{plan.studentId}</td>
              <td><strong className="advisor-plans-name">{plan.studentName}</strong></td>
              <td><strong className="coordinator-plan-advisor-name">{plan.advisor.name}</strong><small>{plan.advisor.email}</small></td>
              <td className="advisor-plans-date" title={plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}>{plan.submittedAt ? formatRelative(plan.submittedAt) : "—"}</td>
              <td><Link className="advisor-plan-view-button" to={`/coordinator/graduation-plans/${encodeURIComponent(plan.id)}`} state={{ fromPlans: `${location.pathname}${location.search}` }}>Details</Link></td>
            </tr>)}</tbody>
          </table>
        </div> : null}
      </section>
    </AppPageShell>
  </div>;
}
