import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getScheduleHistory } from "../api/coordinatorApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import ScheduleHistoryTable from "./ScheduleHistoryTable";
import ScheduleHistoryFilters from "./ScheduleHistoryFilters";
import "./coordinator.css";

// Requirement 123: the global history page shows every advising student's
// automatically recorded schedule processing and reopening actions.
export default function ScheduleHistoryPage() {
  const { user } = useAuth();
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
  const feedback = (
    <>
        {loading ? <p className="admin-hint loading-indicator" role="status">Loading schedule history...</p> : null}
        {current && !current.data ? (
          <div className="admin-panel">
            <p className="feedback feedback-error" role="alert">{current.message}</p>
            <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)}>Retry</button>
          </div>
        ) : null}
    </>
  );

  const emptyText = Object.keys(filters).length ? "No schedule activity matches these filters." : undefined;
  const historyFilters = <ScheduleHistoryFilters onApply={setFilters} />;

  if (user?.role === "COORDINATOR") {
    const refreshLabel = loading && state?.data ? "Refreshing..." : "Refresh";
    return (
      <AdvisingDirectoryLayout title="Schedule History" busy={loading} headerStudentCount={countLabel}
        filters={historyFilters} filterAdjacentAction={(
          <button type="button" className="page-back-button coordinator-filter-toggle schedule-history-refresh" aria-label={refreshLabel}
            title={refreshLabel} onClick={() => setReload((value) => value + 1)} disabled={loading}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 5v5h-5M4 19v-5h5m-4.2-4A7.5 7.5 0 0 1 18 7l2 3M4 14l2 3a7.5 7.5 0 0 0 13.2-3" />
            </svg>
          </button>
        )}
      >
        {feedback}
        {current?.data && <ScheduleHistoryTable entries={current.data.entries} emptyText={emptyText} directoryLayout />}
      </AdvisingDirectoryLayout>
    );
  }

  return (
    <AppPageShell
      eyebrow="ADVISING RECORDS"
      title="Schedule history."
      description="Search by student ID or staff name/email, and filter automatically recorded processing and reopening actions. Newest first."
      backTo="/home"
      backLabel={user?.role === "ADMINISTRATOR" ? "Back to dashboard" : "Back to overview"}
      actions={(
        <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)} disabled={loading}>
          {loading && state?.data ? "Refreshing..." : "Refresh"}
        </button>
      )}
    >
      {historyFilters}
      {feedback}
      {current?.data ? (
        <section className="admin-panel table-panel coordinator-table-panel" aria-label="Schedule history">
          <p className="admin-hint">{countLabel}</p>
          <ScheduleHistoryTable entries={current.data.entries}
            emptyText={emptyText} />
        </section>
      ) : null}
    </AppPageShell>
  );
}
