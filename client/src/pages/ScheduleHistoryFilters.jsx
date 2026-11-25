import { useState } from "react";
import AdminFilterDateInput from "../components/AdminFilterDateInput";

const emptyFilters = { search: "", action: "", occurredFrom: "", occurredTo: "" };

export default function ScheduleHistoryFilters({ onApply }) {
  const [draft, setDraft] = useState(emptyFilters);
  const [error, setError] = useState("");
  const update = (event) => {
    setDraft((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };
  return (
    <form className="schedule-history-filters" aria-label="Schedule history filters" noValidate onSubmit={(event) => {
      event.preventDefault();
      if (draft.occurredFrom && draft.occurredTo && draft.occurredTo < draft.occurredFrom) {
        setError("The end date must be on or after the start date.");
        return;
      }
      setError("");
      onApply(Object.fromEntries(Object.entries({ ...draft, search: draft.search.trim() }).filter(([, value]) => value !== "")));
    }}>
      <label className="schedule-history-search">Search history
        <input type="search" name="search" value={draft.search} onChange={update}
          placeholder="Student ID, staff name or GUC email" maxLength={100} />
      </label>
      <label>Action type
        <select name="action" value={draft.action} onChange={update}>
          <option value="">All actions</option>
          <option value="PROCESSED">Processed</option>
          <option value="REOPENED">Reopened</option>
        </select>
      </label>
      <label>From date<AdminFilterDateInput label="From date" name="occurredFrom" value={draft.occurredFrom} onChange={update} /></label>
      <label>To date<AdminFilterDateInput label="To date" name="occurredTo" value={draft.occurredTo} onChange={update} /></label>
      <button type="submit" className="secondary-button">Apply filters</button>
      <button type="button" className="secondary-button" onClick={() => {
        setDraft(emptyFilters); setError(""); onApply({});
      }}>Clear filters</button>
      <p className="admin-hint">Dates include both selected days (UTC). Either date may be left empty.</p>
      {error && <p className="eligible-courses-error" role="alert">{error}</p>}
    </form>
  );
}
