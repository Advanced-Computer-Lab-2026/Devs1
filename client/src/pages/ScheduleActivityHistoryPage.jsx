import ContentSkeleton from "../components/ContentSkeleton";
import AdminFilterDateInput from "../components/AdminFilterDateInput";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  listScheduleActivities,
  exportScheduleActivitiesCsv,
  getScheduleActivityErrorMessage,
} from "../api/scheduleActivityApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import { operationToast } from "../utils/operationToast";
import "./coordinator.css";
import "./directoryScrollbar.css";

const columns = ["Student", "Academic term", "Action", "Schedule version", "Staff member", "Date & time", "Reopening reason"];
const roleLabels = { ADVISOR: "Advisor", COORDINATOR: "Coordinator", ADMINISTRATOR: "Administrator" };
const actionLabels = { PROCESSED: "Processed", REOPENED: "Reopened" };

export default function ScheduleActivityHistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const searchParam = searchParams.get("search") || "";
  const actionParam = searchParams.get("action") || "";
  const fromParam = searchParams.get("from") || "";
  const toParam = searchParams.get("to") || "";
  const studentIdParam = searchParams.get("studentId") || "";

  const [searchText, setSearchText] = useState(searchParam);
  const [previousSearch, setPreviousSearch] = useState(searchParam);
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef(false);
  const query = JSON.stringify({
    search: searchParam.trim() || undefined,
    action: actionParam.trim() || undefined,
    from: fromParam.trim() || undefined,
    to: toParam.trim() || undefined,
    studentId: studentIdParam.trim() || undefined,
  });
  const rangeError = fromParam && toParam && fromParam > toParam ? "The end date must be on or after the start date." : "";

  if (previousSearch !== searchParam) {
    setPreviousSearch(searchParam);
    setSearchText(searchParam);
  }

  useEffect(() => {
    if (rangeError) return undefined;
    let cancelled = false;

    listScheduleActivities(JSON.parse(query))
      .then(({ data }) => {
        if (!cancelled) setResult({ query, reload, activities: data.activities || [] });
      })
      .catch((error) => {
        if (!cancelled) {
          setResult({ query, reload, error: getScheduleActivityErrorMessage(error, "Failed to load schedule activity history.") });
        }
      });

    return () => { cancelled = true; };
  }, [query, reload, rangeError]);

  const loading = !rangeError && (result?.query !== query || result?.reload !== reload);
  const activities = loading || rangeError ? null : result?.activities;
  const loadError = rangeError || (loading ? "" : result?.error);
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(activities || [], query, () => tableScrollRef.current?.scrollTo({ top: 0 }));

  const updateParam = (key, value) => {
    const newParams = new URLSearchParams(searchParams);
    if (value && String(value).trim()) {
      newParams.set(key, String(value).trim());
    } else {
      newParams.delete(key);
    }
    setSearchParams(newParams);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    updateParam("search", searchText);
  };

  const handleClearSearch = () => {
    setSearchText("");
    updateParam("search", "");
  };

  const handleResetAllFilters = () => {
    setSearchText("");
    setSearchParams(new URLSearchParams());
  };

  const handleExportCsv = async () => {
    if (exportRef.current || loading || loadError || !activities) return;
    exportRef.current = true;
    setExporting(true);
    operationToast.loading({ key: "schedule-activity-export", title: "Exporting schedule activity", description: "Preparing the filtered CSV file." });

    try {
      const response = await exportScheduleActivitiesCsv(JSON.parse(query));

      const blob = new Blob([response.data], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const filename = `schedule-activity-history-${new Date().toISOString().slice(0, 10)}.csv`;

      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      operationToast.success({ key: "schedule-activity-export", title: "Schedule activity exported", description: "The filtered CSV file has been downloaded." });
    } catch (error) {
      operationToast.error({
        key: "schedule-activity-export",
        title: "Export failed",
        description: getScheduleActivityErrorMessage(error, "Failed to export schedule activity history."),
        button: { title: "Retry", onClick: () => { void handleExportCsv(); } },
      });
    } finally {
      exportRef.current = false;
      setExporting(false);
    }
  };

  const hasActiveFilters = Boolean(
    searchParam || actionParam || fromParam || toParam || studentIdParam
  );

  const filters = (
    <form className="directory-record-filters" aria-label="Schedule activity filters" onSubmit={handleSearchSubmit}>
      <div>
        <label htmlFor="activity-search">Search history</label>
        <input id="activity-search" type="search" value={searchText} onChange={(event) => setSearchText(event.target.value)}
          placeholder="Student ID, staff name, or GUC email" maxLength={160} />
      </div>
      <div>
        <label htmlFor="activity-action">Action type</label>
        <select id="activity-action" value={actionParam} onChange={(event) => updateParam("action", event.target.value)}>
          <option value="">All actions</option>
          <option value="PROCESSED">Processed</option>
          <option value="REOPENED">Reopened</option>
        </select>
      </div>
      <div>
        <label htmlFor="filter-from">From date</label>
        <AdminFilterDateInput id="filter-from" label="From date" value={fromParam} onChange={(event) => updateParam("from", event.target.value)} />
      </div>
      <div>
        <label htmlFor="filter-to">To date</label>
        <AdminFilterDateInput id="filter-to" label="To date" value={toParam} onChange={(event) => updateParam("to", event.target.value)} />
      </div>
      <div className="directory-filter-actions">
        <button className="primary-button" type="submit">Search</button>
        {searchText ? <button className="secondary-button" type="button" onClick={handleClearSearch}>Clear search</button> : null}
        {hasActiveFilters ? <button className="secondary-button" type="button" onClick={handleResetAllFilters}>Clear filters</button> : null}
      </div>
      <p className="admin-hint">Date filters include both selected days (UTC). Either date may be left empty.</p>
    </form>
  );

  const exportLabel = exporting ? "Exporting..." : "Export CSV";

  return (
    <div className="schedule-history-directory">
    <AdvisingDirectoryLayout title="Schedule Activity History" filters={filters} busy={loading} onResetFilters={handleResetAllFilters}
      headerStudentCount={activities ? `${activities.length} record${activities.length === 1 ? "" : "s"}` : null}
      filterAdjacentAction={
        <button className="page-back-button directory-export-button" type="button" onClick={handleExportCsv}
          disabled={exporting || loading || Boolean(loadError) || !activities} aria-label={exportLabel} title="Export all filtered results as CSV">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
          </svg>
          <span className="directory-export-label">{exportLabel}</span>
        </button>
      }
    >
      {loadError ? <div className="admin-panel" role="alert"><p className="eligible-courses-error">{loadError}</p>
        {!rangeError && <button className="secondary-button" type="button" onClick={() => setReload((value) => value + 1)}>Retry history</button>}
      </div> : null}
      {loading ? (
          <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table advising-table schedule-history-table" tableWrapClassName="advisor-plans-table-wrap" columns={columns} label="Loading schedule activity history..." />
      ) : loadError ? null : activities.length === 0 ? (
        <p className="admin-hint">No schedule activity records match your search and filters.</p>
      ) : (
        <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Schedule activity history table" tabIndex={0}>
          <table className="advisor-plans-table advisor-directory-table advising-table schedule-history-table" aria-label="Schedule activity history">
            <thead>
              <tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr>
            </thead>
            <tbody>
              {paging.visibleRows.map((activity) => (
                <tr key={activity.id}>
                  <td>
                    <span className="cell-primary schedule-history-student-name">{activity.student.fullName}</span>
                    <span className="cell-secondary mono">{activity.student.studentId}</span>
                    {activity.student.major ? (
                      <span className="cell-secondary">{activity.student.major} · Sem {activity.student.currentSemester}</span>
                    ) : null}
                  </td>
                  <td>{activity.academicTerm || <span className="cell-muted">Unavailable</span>}</td>
                  <td><span className={`status-badge schedule-history-${activity.action.toLowerCase()}`}>{actionLabels[activity.action] || activity.action}</span></td>
                  <td className="mono">Version {activity.scheduleVersion}</td>
                  <td>
                    <span className="cell-primary">{activity.staff.fullName}</span>
                    <span className="cell-secondary">{activity.staff.email}</span>
                    <span className="cell-secondary">{roleLabels[activity.staff.role] || activity.staff.role}</span>
                  </td>
                  <td className="cell-nowrap">{activity.occurredAt ? new Date(activity.occurredAt).toLocaleString("en-US", { hour12: true }) : "—"}</td>
                  <td className="schedule-history-reason">
                    {activity.action === "REOPENED" ? activity.reopeningReason || "No reason recorded" : (
                      <span className="cell-muted">Not applicable</span>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="advisor-plans-grid-fill" aria-hidden="true">
                {columns.map((column) => <td key={column} />)}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <DirectoryPagination arrows pagination={paging} label="Schedule activity history pages" noun="records" loading={loading} />
    </AdvisingDirectoryLayout>
    </div>
  );
}
