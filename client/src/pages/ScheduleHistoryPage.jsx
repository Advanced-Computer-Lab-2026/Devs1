import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getScheduleHistory } from "../api/coordinatorApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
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
      <ScheduleHistoryFilters onApply={setFilters} />
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading schedule history...</p> : null}
      {current && !current.data ? (
        <div className="admin-panel">
          <p className="eligible-courses-error" role="alert">{current.message}</p>
          <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)}>Retry</button>
        </div>
      ) : null}
      {current?.data ? (
        <section className="admin-panel table-panel coordinator-table-panel" aria-label="Schedule history">
          <p className="admin-hint">{current.data.count} recorded action{current.data.count === 1 ? "" : "s"}</p>
          <ScheduleHistoryTable entries={current.data.entries}
            emptyText={Object.keys(filters).length ? "No schedule activity matches these filters." : undefined} />
        </section>
      ) : null}
    </AppPageShell>
  );
}
