import { useRef, useState } from "react";
import FilterPanel from "../components/FilterPanel";

const emptyFilters = { search: "", action: "", occurredFrom: "", occurredTo: "" };

export default function ScheduleHistoryFilters({ onApply }) {
  const [draft, setDraft] = useState(emptyFilters);
  const [error, setError] = useState("");
  const endDate = useRef(null);
  const update = (event) => {
    setDraft((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };
  const apply = (values = draft) => {
      if (values.occurredFrom && values.occurredTo && values.occurredTo < values.occurredFrom) {
        setError("The end date must be on or after the start date.");
        endDate.current?.focus();
        return false;
      }
      setError("");
      onApply(Object.fromEntries(Object.entries({ ...values, search: values.search.trim() }).filter(([, value]) => value !== "")));
  };
  return (
    <form className="directory-search-toolbar history-filter-toolbar" aria-label="Schedule history filters" noValidate onSubmit={(event) => {
      event.preventDefault(); apply();
    }}>
      <label className="schedule-history-search">Search history
        <input type="search" name="search" value={draft.search} onChange={update}
          placeholder="Student ID, staff name or GUC email" maxLength={100} />
      </label>
      <button type="submit" className="primary-button">Search</button>
      <FilterPanel activeCount={[draft.action, draft.occurredFrom, draft.occurredTo].filter(Boolean).length} onApply={() => apply()}
        onReset={() => { const reset = { ...emptyFilters, search: draft.search }; setDraft(reset); apply(reset); }}>
      <div className="filter-row">
      <label>Action type
        <select name="action" value={draft.action} onChange={update}>
          <option value="">All actions</option>
          <option value="PROCESSED">Processed</option>
          <option value="REOPENED">Reopened</option>
        </select>
      </label>
      <label>From date<input type="date" name="occurredFrom" value={draft.occurredFrom} onChange={update} /></label>
      <label>To date<input ref={endDate} type="date" name="occurredTo" value={draft.occurredTo} onChange={update} aria-invalid={Boolean(error)} /></label>
      </div>
      <p className="admin-hint">Dates include both selected days (UTC). Either date may be left empty.</p>
      {error && <p className="eligible-courses-error" role="alert">{error}</p>}
      </FilterPanel>
    </form>
  );
}
