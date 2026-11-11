import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  listScheduleActivities,
  exportScheduleActivitiesCsv,
  getScheduleActivityErrorMessage,
} from "../api/scheduleActivityApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import { readBlobErrorMessage } from "../api/advisingApi";
import "./coordinator.css";
import "./scheduleActivityHistory.css";

const ACTION_BADGE_STYLES = {
  PROCESSED: {
    background: "var(--ui-accent-soft)",
    color: "var(--ui-accent)",
    border: "1px solid var(--ui-line)",
  },
  REOPENED: {
    background: "var(--ui-panel-raised)",
    color: "var(--ui-soft)",
    border: "1px solid var(--ui-line)",
  },
};

export default function ScheduleActivityHistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const searchParam = searchParams.get("search") || "";
  const actionParam = searchParams.get("action") || "";
  const fromParam = searchParams.get("from") || "";
  const toParam = searchParams.get("to") || "";
  const studentIdParam = searchParams.get("studentId") || "";

  const [searchDraft, setSearchDraft] = useState({ source: searchParam, value: searchParam });
  const searchText = searchDraft.source === searchParam ? searchDraft.value : searchParam;
  const setSearchText = value => setSearchDraft({ source: searchParam, value });
  const contextKey = JSON.stringify([searchParam, actionParam, fromParam, toParam, studentIdParam]);
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${contextKey}:${attempt}`;
  const [result, setResult] = useState(null);
  const loading = result?.key !== requestKey;
  const activities = !loading && Array.isArray(result?.activities) ? result.activities : [];
  const loadError = !loading ? result?.error || "" : "";
  const canExport = !loading && !loadError && Array.isArray(result?.activities);
  const [exportResult, setExportResult] = useState(null);
  const exporting = exportResult?.key === contextKey && exportResult.status === "loading";
  const exportFeedback = exportResult?.key === contextKey ? exportResult : null;
  const exportSerial = useRef(0);
  const activeExport = useRef(null);


  useEffect(() => {
    let cancelled = false;

    const params = {};
    if (searchParam.trim()) params.search = searchParam.trim();
    if (actionParam.trim()) params.action = actionParam.trim();
    if (fromParam.trim()) params.from = fromParam.trim();
    if (toParam.trim()) params.to = toParam.trim();
    if (studentIdParam.trim()) params.studentId = studentIdParam.trim();

    listScheduleActivities(params)
      .then((res) => {
        if (!cancelled) {
          if (!Array.isArray(res.data?.activities) || res.data.activities.some(activity =>
            !activity || ["id", "action", "reopeningReason"].some(key => typeof activity[key] !== "string") ||
            typeof activity.student?.fullName !== "string" || typeof activity.student?.studentId !== "string" ||
            typeof activity.staff?.fullName !== "string" || typeof activity.staff?.email !== "string" || typeof activity.staff?.role !== "string")) {
            setResult({ key: requestKey, error: "Schedule activity history is unavailable. Please try again." });
            return;
          }
          setResult({ key: requestKey, activities: res.data.activities });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setResult({ key: requestKey, error: getScheduleActivityErrorMessage(
              err,
              "Failed to load schedule activity history."
            ) });
        }
      });

    return () => {
      cancelled = true;
      exportSerial.current += 1;
      activeExport.current = null;
      setExportResult(null);
    };
  }, [searchParam, actionParam, fromParam, toParam, studentIdParam, requestKey]);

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
    if (!canExport || activeExport.current?.key === contextKey) return;
    const serial = ++exportSerial.current;
    activeExport.current = { key: contextKey, serial };
    setExportResult({ key: contextKey, status: "loading" });

    try {
      const params = {};
      if (searchParam.trim()) params.search = searchParam.trim();
      if (actionParam.trim()) params.action = actionParam.trim();
      if (fromParam.trim()) params.from = fromParam.trim();
      if (toParam.trim()) params.to = toParam.trim();
      if (studentIdParam.trim()) params.studentId = studentIdParam.trim();

      const response = await exportScheduleActivitiesCsv(params);
      if (serial !== exportSerial.current) return;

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

      setExportResult({ key: contextKey, status: "success", text: `Successfully exported ${activities.length} activity record(s) to CSV.` });
    } catch (err) {
      const fallback = "Failed to export schedule activity history.";
      const message = err.response?.data instanceof Blob
        ? await readBlobErrorMessage(err, fallback)
        : getScheduleActivityErrorMessage(err, fallback);
      if (serial === exportSerial.current) setExportResult({ key: contextKey, status: "error", text: message });
    } finally {
      if (serial === exportSerial.current) activeExport.current = null;
    }
  };

  const hasActiveFilters = Boolean(
    searchParam || actionParam || fromParam || toParam || studentIdParam
  );

  return (
    <AppPageShell
      eyebrow="AUDIT & COMPLIANCE"
      title="Schedule audit log"
      description="Search automatically recorded processing and reopening actions, or export the current results."
      backTo="/home"
      backLabel="Back to overview"
    >
      <div className="directory-toolbar">
        <form className="directory-search" role="search" onSubmit={handleSearchSubmit}>
          <label htmlFor="activity-search">Search history<input id="activity-search" type="search" maxLength={100}
            placeholder="Student ID, staff name or GUC email" value={searchText} onChange={(event) => setSearchText(event.target.value)} /></label>
          <button type="submit" className="primary-button">Search</button>
          {searchParam && <button type="button" className="secondary-button" onClick={handleClearSearch}>Clear search</button>}
        </form>
        <FilterPanel activeCount={[actionParam, fromParam, toParam, studentIdParam].filter(Boolean).length} onReset={() => {
          const next = new URLSearchParams(searchParams); ["action", "from", "to", "studentId"].forEach(key => next.delete(key)); setSearchParams(next);
        }}>
          <div className="filter-row">
            <label>Action type<select value={actionParam} onChange={(event) => updateParam("action", event.target.value)}>
              <option value="">All actions</option><option value="PROCESSED">Processed</option><option value="REOPENED">Reopened</option>
            </select></label>
            <label htmlFor="filter-from">From date<input id="filter-from" type="date" value={fromParam} max={toParam || undefined} onChange={(event) => updateParam("from", event.target.value)} /></label>
            <label htmlFor="filter-to">To date<input id="filter-to" type="date" value={toParam} min={fromParam || undefined} onChange={(event) => updateParam("to", event.target.value)} /></label>
          </div>
          <p className="admin-hint">Dates include both selected days (UTC).</p>
        </FilterPanel>
        <button type="button" className="secondary-button" disabled={exporting || !canExport} onClick={handleExportCsv}>
          {exporting ? "Exporting CSV..." : "Export CSV"}
        </button>
      </div>

      {loadError && (
        <div className="feedback feedback-error" role="alert" style={{ marginBottom: "16px" }}>
          <p>{loadError}</p>
          <button className="secondary-button" type="button" onClick={() => setAttempt(value => value + 1)}>Retry history</button>
        </div>
      )}

      {exportFeedback?.text && (
        <div className={`feedback feedback-${exportFeedback.status === "error" ? "error" : "success"}`} role={exportFeedback.status === "error" ? "alert" : "status"}>
          {exportFeedback.text}
        </div>
      )}

      {/* ── Table & List Display ─────────────────────────────────────── */}
      {loading ? (
        <div className="loading-state" role="status">
          <span>Loading schedule activity history...</span>
        </div>
      ) : loadError ? null : activities.length === 0 ? (
        <div className="empty-state">
          <p>No schedule activity records found matching your query.</p>
          {hasActiveFilters && (
            <button
              type="button"
              className="secondary-button"
              onClick={handleResetAllFilters}
              style={{ marginTop: "12px" }}
            >
              Reset all filters
            </button>
          )}
        </div>
      ) : (
        <div className="admin-panel" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--ui-line)" }}>
            <span style={{ fontSize: "12px", color: "var(--ui-muted)", textTransform: "uppercase", letterSpacing: "1px", fontWeight: "700" }}>
              Showing {activities.length} Activity Entry/Entries
            </span>
            <span style={{ fontSize: "12px", color: "var(--ui-soft)" }}>
              Ready for export
            </span>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--ui-line)", color: "var(--ui-muted)", fontSize: "11px", letterSpacing: "0.8px", textTransform: "uppercase" }}>
                  <th style={{ padding: "14px 18px" }}>Student</th>
                  <th style={{ padding: "14px 18px" }}>Action</th>
                  <th style={{ padding: "14px 18px" }}>Version</th>
                  <th style={{ padding: "14px 18px" }}>Staff Member</th>
                  <th style={{ padding: "14px 18px" }}>Date & Time</th>
                  <th style={{ padding: "14px 18px" }}>Reopening Reason</th>
                </tr>
              </thead>
              <tbody>
                {activities.map((act) => {
                  const badgeStyle = ACTION_BADGE_STYLES[act.action] || {
                    background: "var(--ui-panel-raised)",
                    color: "var(--ui-text)",
                  };
                  return (
                    <tr
                      key={act.id}
                      style={{
                        borderBottom: "1px solid var(--ui-line)",
                        transition: "background 150ms ease",
                      }}
                    >
                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ fontWeight: "700", color: "var(--ui-text)" }}>
                          {act.student.fullName}
                        </div>
                        <div style={{ display: "flex", gap: "6px", alignItems: "center", marginTop: "3px" }}>
                          <span
                            style={{
                              fontFamily: "monospace",
                              fontSize: "11px",
                              background: "rgba(255, 255, 255, 0.08)",
                              padding: "2px 5px",
                              borderRadius: "4px",
                              color: "var(--ui-accent)",
                            }}
                          >
                            {act.student.studentId}
                          </span>
                          {act.student.major && (
                            <span style={{ fontSize: "11px", color: "var(--ui-muted)" }}>
                              {act.student.major} · Sem {act.student.currentSemester}
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: "14px 18px" }}>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "4px 10px",
                            borderRadius: "6px",
                            fontSize: "11px",
                            fontWeight: "800",
                            letterSpacing: "0.5px",
                            ...badgeStyle,
                          }}
                        >
                          {act.action}
                        </span>
                      </td>

                      <td style={{ padding: "14px 18px" }}>
                        <span
                          style={{
                            fontFamily: "monospace",
                            fontSize: "12px",
                            color: "var(--ui-soft)",
                            fontWeight: "600",
                          }}
                        >
                          v{act.scheduleVersion}
                        </span>
                      </td>

                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ fontWeight: "600", color: "var(--ui-text)" }}>
                          {act.staff.fullName}
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--ui-muted)" }}>
                          {act.staff.role} · {act.staff.email}
                        </div>
                      </td>

                      <td style={{ padding: "14px 18px", color: "var(--ui-soft)", fontSize: "12px", whiteSpace: "nowrap" }}>
                        {act.occurredAt
                          ? new Date(act.occurredAt).toLocaleString()
                          : "—"}
                      </td>

                      <td className="audit-reason-cell" style={{ padding: "14px 18px", maxWidth: "260px" }}>
                        {act.action === "REOPENED" ? (
                          act.reopeningReason ? <>
                            <span className="audit-reason-preview">{act.reopeningReason.length > 120 ? `${act.reopeningReason.slice(0, 117)}…` : act.reopeningReason}</span>
                            {(act.reopeningReason.length > 120 || act.reopeningReason.includes("\n")) && <details className="audit-full-reason"><summary>Full reason</summary><p>{act.reopeningReason}</p></details>}
                          </> : <span className="cell-muted">No reason recorded</span>
                        ) : (
                          <span style={{ color: "var(--ui-muted)", fontStyle: "italic" }}>
                            N/A (Schedule processed)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppPageShell>
  );
}
