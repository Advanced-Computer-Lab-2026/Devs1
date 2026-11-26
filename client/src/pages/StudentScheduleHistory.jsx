import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentScheduleHistory } from "../api/coordinatorApi";
import ScheduleHistoryTable from "./ScheduleHistoryTable";
import ScheduleHistoryFilters from "./ScheduleHistoryFilters";

// Requirement 123: the selected advising student's processing and reopening history.
export default function StudentScheduleHistory({ studentId }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);
  const [filters, setFilters] = useState({});

  useEffect(() => {
    let cancelled = false;
    getStudentScheduleHistory(studentId, filters)
      .then((response) => { if (!cancelled) setState({ studentId, retry, filters, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ studentId, retry, filters, data: null,
          message: getApiErrorMessage(error, "Unable to load the schedule history.") });
      });
    return () => { cancelled = true; };
  }, [studentId, retry, filters]);

  const current = state?.studentId === studentId && state.retry === retry && state.filters === filters ? state : null;

  return (
    <section className="student-schedule-history" aria-label="Schedule history">
      <h3 className="panel-title">Schedule history</h3>
      <ScheduleHistoryFilters onApply={setFilters} />
      {!current ? <ContentSkeleton variant="table" columns={["Date and time", "Action", "Schedule version", "Staff member", "Reopening reason"]} label="Loading schedule history..." /> : null}
      {current && !current.data ? (
        <>
          <p className="eligible-courses-error" role="alert">{current.message}</p>
          <button className="secondary-button action-text-button" type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry schedule history
          </button>
        </>
      ) : null}
      {current?.data ? (
        <ScheduleHistoryTable entries={current.data.entries} showStudent={false}
          emptyText={Object.keys(filters).length ? "No schedule activity matches these filters." : "This student's schedule has not been processed or reopened yet."} />
      ) : null}
    </section>
  );
}
