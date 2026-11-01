import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getScheduleHistory } from "../api/coordinatorApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import ScheduleHistoryTable from "./ScheduleHistoryTable";
import "./coordinator.css";

// Requirement 123: the global history page shows every advising student's
// automatically recorded schedule processing and reopening actions.
export default function ScheduleHistoryPage() {
  const { user } = useAuth();
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getScheduleHistory()
      .then((response) => { if (!cancelled) setState({ reload, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ reload, data: null, message: getApiErrorMessage(error, "Unable to load the schedule history.") });
      });
    return () => { cancelled = true; };
  }, [reload]);

  const loading = !state || state.reload !== reload;

  return (
    <AppPageShell
      eyebrow="ADVISING RECORDS"
      title="Schedule history."
      description="Every advising schedule that was processed or reopened, recorded automatically when the action happened. Newest first."
      backTo="/home"
      backLabel={user?.role === "ADMINISTRATOR" ? "Back to dashboard" : "Back to overview"}
      actions={(
        <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)} disabled={loading}>
          {loading && state?.data ? "Refreshing..." : "Refresh"}
        </button>
      )}
    >
      {!state ? <p className="admin-hint loading-indicator" role="status">Loading schedule history...</p> : null}
      {state && !state.data ? (
        <div className="admin-panel">
          <p className="feedback feedback-error" role="alert">{state.message}</p>
          <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)}>Retry</button>
        </div>
      ) : null}
      {state?.data ? (
        <section className="admin-panel table-panel coordinator-table-panel" aria-label="Schedule history">
          <p className="admin-hint">{state.data.count} recorded action{state.data.count === 1 ? "" : "s"}</p>
          <ScheduleHistoryTable entries={state.data.entries} />
        </section>
      ) : null}
    </AppPageShell>
  );
}
