import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getScheduleHistory } from "../api/coordinatorApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import ScheduleHistoryTable from "./ScheduleHistoryTable";
import ScheduleHistoryFilters from "./ScheduleHistoryFilters";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import "./coordinator.css";

// Requirement 123: the global history page shows every advising student's
// automatically recorded schedule processing and reopening actions.
export default function ScheduleHistoryPage() {
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState({});
  const [filterResetKey, setFilterResetKey] = useState(0);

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
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(current?.data?.entries || [], JSON.stringify(filters), () => tableScrollRef.current?.scrollTo({ top: 0 }));

  const count = current?.data?.count;
  const countLabel = count == null ? null : `${count} recorded action${count === 1 ? "" : "s"}`;
  const emptyText = Object.keys(filters).length ? "No schedule activity matches these filters." : undefined;
  const refreshLabel = loading && state?.data ? "Refreshing..." : "Refresh";
  const refresh = () => setReload((value) => value + 1);

  return (
    <div className="schedule-history-directory">
    <AdvisingDirectoryLayout title="Schedule history" busy={loading} headerStudentCount={countLabel}
      onResetFilters={() => { setFilters({}); setFilterResetKey((key) => key + 1); }}
      filters={<ScheduleHistoryFilters key={filterResetKey} onApply={setFilters} />} filterAdjacentAction={(
        <button type="button" className="page-back-button coordinator-filter-toggle schedule-history-refresh" aria-label={refreshLabel}
          title={refreshLabel} onClick={refresh} disabled={loading}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 5v5h-5M4 19v-5h5m-4.2-4A7.5 7.5 0 0 1 18 7l2 3M4 14l2 3a7.5 7.5 0 0 0 13.2-3" />
          </svg>
        </button>
      )}
    >
      {loading ? <ContentSkeleton variant="table" columns={["Student", "Action", "Schedule version", "Staff member", "Date and time", "Reopening reason"]} label="Loading schedule history..." /> : null}
      {current && !current.data ? (
        <div className="admin-panel">
          <p className="feedback feedback-error" role="alert">{current.message}</p>
          <button type="button" className="secondary-button" onClick={refresh}>Retry</button>
        </div>
      ) : null}
      {current?.data && <ScheduleHistoryTable entries={paging.visibleRows} scrollRef={tableScrollRef} emptyText={emptyText} directoryLayout />}
      <DirectoryPagination arrows pagination={paging} label="Schedule history pages" noun="actions" loading={loading} />
    </AdvisingDirectoryLayout>
    </div>
  );
}
