import { useEffect, useId, useRef, useState } from "react";
import TableSearch from "../components/TableSearch";
import "./adminFilters.css";
import DatePicker from "../components/DatePicker";

const emptyFilters = { search: "", action: "", occurredFrom: "", occurredTo: "" };

export default function ScheduleHistoryFilters(props) {
  return props.compact ? <CompactHistoryFilters {...props} /> : <StandardHistoryFilters {...props} />;
}

function StandardHistoryFilters({ onApply, exportAction }) {
  const [draft, setDraft] = useState(emptyFilters);
  const [dateResetKey, setDateResetKey] = useState(0);
  const [error, setError] = useState("");
  const update = (event) => {
    setDraft((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };
  return (
    <div className="student-history-toolbar">
    <details className="student-history-controls">
      <summary className="page-back-button">Search and filters</summary>
    <form className="schedule-history-filters catalogue-filter-workspace table-local-filters" aria-label="Schedule history filters" onSubmit={(event) => {
      event.preventDefault();
      if (draft.occurredFrom && draft.occurredTo && draft.occurredTo < draft.occurredFrom) {
        setError("The end date must be on or after the start date.");
        return;
      }
      setError("");
      onApply(Object.fromEntries(Object.entries({ ...draft, search: draft.search.trim() }).filter(([, value]) => value !== "")));
    }}>
      <div className="table-local-filter-toolbar">
      <TableSearch label="Search history">
        <input type="search" name="search" value={draft.search} onChange={update}
          placeholder="Staff name or GUC email" maxLength={100} />
      </TableSearch>
      <div className="coordinator-graduation-filters">
      <label>Action type
        <select name="action" aria-label="Action type" value={draft.action} onChange={update}>
          <option value="">All actions</option>
          <option value="PROCESSED">Processed</option>
          <option value="REOPENED">Reopened</option>
        </select>
      </label>
      <label>From date<DatePicker key={dateResetKey} label="From date" name="occurredFrom" value={draft.occurredFrom} onChange={update} /></label>
      <label>To date<DatePicker key={dateResetKey} label="To date" name="occurredTo" value={draft.occurredTo} onChange={update} /></label>
      <button type="submit" className="secondary-button action-text-button">Apply filters</button>
      <button type="button" className="secondary-button action-text-button" onClick={() => {
        setDraft(emptyFilters); setDateResetKey((key) => key + 1); setError(""); onApply({});
      }}>Clear filters</button>
      <p className="admin-hint">Dates include both selected days (UTC). Either date may be left empty.</p>
      {error && <p className="eligible-courses-error" role="alert">{error}</p>}
      </div>
      </div>
    </form>
    </details>
    {exportAction}
    </div>
  );
}


function CompactHistoryFilters({ onApply, filtersActive = false }) {
  const [draft, setDraft] = useState(emptyFilters);
  const [dateResetKey, setDateResetKey] = useState(0);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const applied = useRef("{}");
  const error = draft.occurredFrom && draft.occurredTo && draft.occurredTo < draft.occurredFrom
    ? "The end date must be on or after the start date." : "";
  useEffect(() => {
    if (error) return;
    const filters = Object.fromEntries(Object.entries({ ...draft, search: draft.search.trim() }).filter(([, value]) => value !== ""));
    const signature = JSON.stringify(filters);
    if (signature === applied.current) return;
    const timer = window.setTimeout(() => {
      applied.current = signature;
      onApply(filters);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [draft, error, onApply]);
  const update = (event) => setDraft((current) => ({ ...current, [event.target.name]: event.target.value }));
  return <div className="student-history-toolbar is-compact">
    <div className={`student-history-compact-tools${open ? " is-filters-open" : ""}`}>
      <TableSearch label="Search history">
        <input name="search" value={draft.search} onChange={update} placeholder="Staff name or GUC email" maxLength={100} />
      </TableSearch>
      <div className="student-history-reset-slot" inert={!open} aria-hidden={!open}>
        <button type="button" className="page-back-button student-history-filter-toggle student-history-filter-reset" aria-label="Clear filters" title="Clear filters" onClick={() => {
          setDraft(emptyFilters); setDateResetKey((key) => key + 1); applied.current = "{}"; onApply({});
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6" /></svg>
        </button>
      </div>
      <button className="page-back-button student-history-filter-toggle" type="button"
        aria-label="Filter schedule history" title="Filter schedule history" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
        {filtersActive ? <span className="student-history-filter-active" aria-hidden="true" /> : null}
      </button>
    </div>
    <form id={panelId} hidden={!open} className="schedule-history-filters catalogue-filter-workspace table-local-filters"
      aria-label="Schedule history filters" noValidate onSubmit={(event) => event.preventDefault()}>
      <div className="coordinator-graduation-filters">
        <label>Action type
          <select name="action" aria-label="Action type" value={draft.action} onChange={update}>
            <option value="">All actions</option><option value="PROCESSED">Processed</option><option value="REOPENED">Reopened</option>
          </select>
        </label>
        <label>From date<DatePicker key={dateResetKey} label="From date" name="occurredFrom" value={draft.occurredFrom} onChange={update} /></label>
        <label>To date<DatePicker key={dateResetKey} label="To date" name="occurredTo" value={draft.occurredTo} onChange={update} /></label>
        {error ? <p className="eligible-courses-error" role="alert">{error}</p> : null}
      </div>
    </form>
  </div>;
}
