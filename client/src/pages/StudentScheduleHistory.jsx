import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentScheduleHistory } from "../api/coordinatorApi";
import ScheduleHistoryTable from "./ScheduleHistoryTable";

// Requirement 123: the selected advising student's processing and reopening history.
export default function StudentScheduleHistory({ studentId }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getStudentScheduleHistory(studentId)
      .then((response) => { if (!cancelled) setState({ studentId, retry, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ studentId, retry, data: null,
          message: getApiErrorMessage(error, "Unable to load the schedule history.") });
      });
    return () => { cancelled = true; };
  }, [studentId, retry]);

  const current = state?.studentId === studentId && state.retry === retry ? state : null;

  return (
    <section className="student-schedule-history" aria-label="Schedule history">
      <h3 className="panel-title">Schedule history</h3>
      {!current ? <p className="admin-hint loading-indicator" role="status">Loading schedule history...</p> : null}
      {current && !current.data ? (
        <>
          <p className="eligible-courses-error" role="alert">{current.message}</p>
          <button className="secondary-button" type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry schedule history
          </button>
        </>
      ) : null}
      {current?.data ? (
        <ScheduleHistoryTable entries={current.data.entries} showStudent={false}
          emptyText="This student's schedule has not been processed or reopened yet." />
      ) : null}
    </section>
  );
}
