import { useRef, useState } from "react";
import TableSearch from "../components/TableSearch";
import "./adminFilters.css";
import AdminFilterDateInput from "../components/AdminFilterDateInput";

const emptyFilters = { search: "", action: "", occurredFrom: "", occurredTo: "" };

export default function ScheduleHistoryFilters({ onApply }) {
  const [draft, setDraft] = useState(emptyFilters);
  const [error, setError] = useState("");
  const panel = useRef(null);
  const update = (event) => {
    setDraft((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };
  return (
    <form className="schedule-history-filters catalogue-filter-workspace table-local-filters" aria-label="Schedule history filters" noValidate onSubmit={(event) => {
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
          placeholder="Student ID, staff name or GUC email" maxLength={100} />
      </TableSearch>
      <details ref={panel} className="table-local-filter-disclosure">
        <summary className="page-back-button" aria-label="Filters" title="Filters"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" /></svg></summary>
        <div className="coordinator-filters-card table-local-filter-panel">
          <header className="advisor-plan-block-heading coordinator-filters-heading"><h4>Filters</h4><button className="coordinator-filter-close" type="button" aria-label="Close filters" onClick={() => { panel.current.open = false; panel.current.querySelector("summary").focus(); }}>×</button></header>
          <div className="coordinator-graduation-filters">
      <label>Action type
        <select name="action" aria-label="Action type" value={draft.action} onChange={update}>
          <option value="">All actions</option>
          <option value="PROCESSED">Processed</option>
          <option value="REOPENED">Reopened</option>
        </select>
      </label>
      <label>From date<AdminFilterDateInput label="From date" name="occurredFrom" value={draft.occurredFrom} onChange={update} /></label>
      <label>To date<AdminFilterDateInput label="To date" name="occurredTo" value={draft.occurredTo} onChange={update} /></label>
      <button type="submit" className="secondary-button action-text-button">Apply filters</button>
      <button type="button" className="secondary-button action-text-button" onClick={() => {
        setDraft(emptyFilters); setError(""); onApply({});
      }}>Clear filters</button>
      <p className="admin-hint">Dates include both selected days (UTC). Either date may be left empty.</p>
      {error && <p className="eligible-courses-error" role="alert">{error}</p>}
          </div>
        </div>
      </details>
      </div>
    </form>
  );
}
