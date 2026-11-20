import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getScheduleHistory } from "../api/coordinatorApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import ScheduleHistoryTable from "./ScheduleHistoryTable";
import ScheduleHistoryFilters from "./ScheduleHistoryFilters";
import "./coordinator.css";

// Requirement 123: the global history page shows every advising student's
// automatically recorded schedule processing and reopening actions.
export default function ScheduleHistoryPage() {
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState({});

  useEffect(() => {
    let cancelled = false;
    getScheduleHistory(filters)
      .then((response) => { if (!cancelled) setState({ reload, filters, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ reload, filters, data: null, message: getApiErrorMessage(error, "Unable to load the schedule history.") });
      });
    return () => { cancelled = true; };
  }, [reload, filters]);

  const current = state?.reload === reload && state.filters === filters ? state : null;
  const loading = !current;

  const count = current?.data?.count;
  const countLabel = count == null ? null : `${count} recorded action${count === 1 ? "" : "s"}`;
  const emptyText = Object.keys(filters).length ? "No schedule activity matches these filters." : undefined;
  const refreshLabel = loading && state?.data ? "Refreshing..." : "Refresh";
  const refresh = () => setReload((value) => value + 1);

  return (
    <AdvisingDirectoryLayout title="Schedule history" busy={loading} headerStudentCount={countLabel}
      filters={<ScheduleHistoryFilters onApply={setFilters} />} filterAdjacentAction={(
        <button type="button" className="page-back-button coordinator-filter-toggle schedule-history-refresh" aria-label={refreshLabel}
          title={refreshLabel} onClick={refresh} disabled={loading}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 5v5h-5M4 19v-5h5m-4.2-4A7.5 7.5 0 0 1 18 7l2 3M4 14l2 3a7.5 7.5 0 0 0 13.2-3" />
          </svg>
        </button>
      )}
    >
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading schedule history...</p> : null}
      {current && !current.data ? (
        <div className="admin-panel">
          <p className="feedback feedback-error" role="alert">{current.message}</p>
          <button type="button" className="secondary-button" onClick={refresh}>Retry</button>
        </div>
      ) : null}
      {current?.data && <ScheduleHistoryTable entries={current.data.entries} emptyText={emptyText} directoryLayout />}
    </AdvisingDirectoryLayout>
  );
}
