import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentScheduleHistory } from "../api/coordinatorApi";
import ScheduleHistoryTable from "./ScheduleHistoryTable";
import ScheduleHistoryFilters from "./ScheduleHistoryFilters";
import { studentHistoryCsv } from "../utils/studentHistoryCsv";
import ScheduleHistoryDetailsModal from "./ScheduleHistoryDetailsModal";
import "./studentScheduleHistory.css";

// Requirement 123: the selected advising student's processing and reopening history.
export default function StudentScheduleHistory({ studentId, showHeading = true, compact = false, renderPanel }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);
  const [filters, setFilters] = useState({});
  const [selectedEntry, setSelectedEntry] = useState(null);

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

  const exportHistory = () => {
    if (!current?.data?.entries?.length) return;
    const url = URL.createObjectURL(new Blob([studentHistoryCsv(current.data.entries)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `schedule-history-${String(studentId).replace(/[^a-z0-9-]/gi, "_")}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const Container = showHeading ? "section" : "div";
  const exportAction = <button type="button" className={`secondary-button action-text-button student-history-export${renderPanel ? " student-history-header-export" : ""}`} onClick={exportHistory}
    disabled={!current?.data?.entries?.length} title="Export the currently filtered student history">Export CSV</button>;
  const content = (
    <Container className="student-schedule-history" aria-label={showHeading ? "Schedule history" : undefined}>
      {showHeading ? <div className="student-history-heading">
        <h3 className="panel-title">Schedule history</h3>
      </div> : null}
      <ScheduleHistoryFilters onApply={setFilters} exportAction={renderPanel ? null : exportAction} compact={compact} filtersActive={Object.keys(filters).length > 0} />
      {!current ? <ContentSkeleton variant="table" columns={compact ? ["Date", "Action", "Schedule version", "Staff member"] : ["Date and time", "Action", "Schedule version", "Staff member", "Reopening reason"]} label="Loading schedule history..." /> : null}
      {current && !current.data ? (
        <>
          <p className="eligible-courses-error" role="alert">{current.message}</p>
          <button className="secondary-button action-text-button" type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry schedule history
          </button>
        </>
      ) : null}
      {current?.data ? (
        <ScheduleHistoryTable entries={current.data.entries} showStudent={false} compact={compact} onSelect={compact ? setSelectedEntry : undefined}
          emptyText={Object.keys(filters).length ? "No schedule activity matches these filters." : "This student's schedule has not been processed or reopened yet."} />
      ) : null}
      {selectedEntry ? <ScheduleHistoryDetailsModal entry={selectedEntry} studentId={studentId} onClose={() => setSelectedEntry(null)} /> : null}
    </Container>
  );
  return renderPanel ? renderPanel(content, exportAction) : content;
}
