import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  listScheduleActivities,
  exportScheduleActivitiesCsv,
  getScheduleActivityErrorMessage,
} from "../api/scheduleActivityApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import "./coordinator.css";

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
  const [loadedContext, setLoadedContext] = useState(null);
  const loading = loadedContext !== contextKey;
  const [activities, setActivities] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [errorMessage, setError] = useState("");
  const error = loading ? "" : errorMessage;
  const [successMessage, setSuccessMessage] = useState("");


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
          setActivities(res.data.activities || []);
          setError("");
          setLoadedContext(contextKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            getScheduleActivityErrorMessage(
              err,
              "Failed to load schedule activity history."
            )
          );
          setLoadedContext(contextKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchParam, actionParam, fromParam, toParam, studentIdParam, contextKey]);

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
    setExporting(true);
    setError("");
    setSuccessMessage("");

    try {
      const params = {};
      if (searchParam.trim()) params.search = searchParam.trim();
      if (actionParam.trim()) params.action = actionParam.trim();
      if (fromParam.trim()) params.from = fromParam.trim();
      if (toParam.trim()) params.to = toParam.trim();
      if (studentIdParam.trim()) params.studentId = studentIdParam.trim();

      const response = await exportScheduleActivitiesCsv(params);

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

      setSuccessMessage(`Successfully exported ${activities.length} activity record(s) to CSV.`);
    } catch (err) {
      setError(
        getScheduleActivityErrorMessage(
          err,
          "Failed to export schedule activity history."
        )
      );
    } finally {
      setExporting(false);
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
        <button type="button" className="secondary-button" disabled={exporting || loading} onClick={handleExportCsv}>
          {exporting ? "Exporting CSV..." : "Export CSV"}
        </button>
      </div>

      {error && (
        <div className="feedback feedback-error" role="alert" style={{ marginBottom: "16px" }}>
          {error}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          style={{
            padding: "12px 16px",
            borderRadius: "8px",
            background: "rgba(86, 199, 160, 0.15)",
            border: "1px solid rgba(86, 199, 160, 0.3)",
            color: "#56c7a0",
            fontSize: "13px",
            fontWeight: "600",
            marginBottom: "16px",
          }}
        >
          {successMessage}
        </div>
      )}

      {/* ── Table & List Display ─────────────────────────────────────── */}
      {loading ? (
        <div className="loading-state">
          <span>Loading schedule activity history...</span>
        </div>
      ) : activities.length === 0 ? (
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
                    background: "rgba(255, 255, 255, 0.1)",
                    color: "#fff",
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

                      <td style={{ padding: "14px 18px", maxWidth: "260px" }}>
                        {act.action === "REOPENED" ? (
                          <div
                            style={{
                              color: act.reopeningReason ? "var(--ui-soft)" : "var(--ui-muted)",
                              fontStyle: act.reopeningReason ? "normal" : "italic",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={act.reopeningReason}
                          >
                            {act.reopeningReason || "No reason recorded"}
                          </div>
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
