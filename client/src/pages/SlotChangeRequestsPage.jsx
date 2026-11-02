import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { listSlotChangeRequests, getSlotChangeErrorMessage } from "../api/slotChangeApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import SlotComparison from "./SlotComparison";
import SlotChangeRequestDetails from "./SlotChangeRequestDetails";
import "./coordinator.css";

const STATUS_BADGE_STYLES = {
  PENDING: {
    background: "rgba(234, 179, 8, 0.15)",
    color: "#fde047",
    border: "1px solid rgba(234, 179, 8, 0.3)",
  },
  APPROVED: {
    background: "rgba(86, 199, 160, 0.15)",
    color: "#56c7a0",
    border: "1px solid rgba(86, 199, 160, 0.3)",
  },
  REJECTED: {
    background: "rgba(239, 68, 68, 0.15)",
    color: "#fca5a5",
    border: "1px solid rgba(239, 68, 68, 0.3)",
  },
  WITHDRAWN: {
    background: "rgba(148, 163, 184, 0.15)",
    color: "#94a3b8",
    border: "1px solid rgba(148, 163, 184, 0.25)",
  },
};

export default function SlotChangeRequestsPage() {
  const { user } = useAuth();
  const isCoordinator = user?.role === "COORDINATOR" || user?.role === "ADMINISTRATOR";

  const [searchParams, setSearchParams] = useSearchParams();
  const searchParam = searchParams.get("search") || "";
  const statusParam = searchParams.get("status") || "";
  const advisorParam = searchParams.get("advisor") || "";
  const courseParam = searchParams.get("course") || "";
  const submissionDateParam = searchParams.get("submissionDate") || "";
  // Requirement 46: the request opened from the results, kept with the filters.
  const selectedRequestId = searchParams.get("request") || "";
  const [listReload, setListReload] = useState(0);

  const [searchText, setSearchText] = useState(searchParam);
  const [requests, setRequests] = useState([]);
  const [filterOptions, setFilterOptions] = useState({
    advisors: [],
    courses: [],
    statuses: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comparisonId, setComparisonId] = useState(null);
  const canCompare = ["ADVISOR", "COORDINATOR"].includes(user?.role);

  useEffect(() => {
    setSearchText(searchParam);
  }, [searchParam]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    const params = {};
    if (searchParam.trim()) params.search = searchParam.trim();
    if (statusParam.trim()) params.status = statusParam.trim();
    if (advisorParam.trim()) params.advisor = advisorParam.trim();
    if (courseParam.trim()) params.course = courseParam.trim();
    if (submissionDateParam.trim()) params.submissionDate = submissionDateParam.trim();

    listSlotChangeRequests(params)
      .then((res) => {
        if (!cancelled) {
          setRequests(res.data.requests || []);
          if (res.data.filterOptions) {
            setFilterOptions(res.data.filterOptions);
          }
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(getSlotChangeErrorMessage(err, "Failed to load slot-change requests."));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchParam, statusParam, advisorParam, courseParam, submissionDateParam, listReload]);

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

  const openDetails = (requestId) => {
    setComparisonId(null);
    updateParam("request", requestId);
  };
  const closeDetails = () => updateParam("request", "");

  const hasActiveFilters = Boolean(
    searchParam || statusParam || advisorParam || courseParam || submissionDateParam
  );

  return (
    <AppPageShell
      eyebrow="ADVISING OPERATIONS"
      title="Slot-Change Requests."
      description="Review and manage student slot-change requests. Filter by status, advisor, course, submission date, or search by student ID, name, or course code."
      backTo="/home"
      backLabel="Back to overview"
    >
      {/* ── Search Bar ────────────────────────────────────────── */}
      <div className="filter-grid" style={{ marginBottom: "18px" }}>
        <form onSubmit={handleSearchSubmit} style={{ display: "flex", gap: "10px", width: "100%", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: "260px", position: "relative" }}>
            <input
              type="text"
              placeholder="Search by student ID (e.g. 61-10001), student name, or course code..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{
                width: "100%",
                padding: "12px 14px",
                paddingRight: searchText ? "40px" : "14px",
                background: "var(--ui-panel-raised, #202223)",
                border: "1px solid var(--ui-line, rgba(255, 255, 255, 0.15))",
                borderRadius: "10px",
                color: "var(--ui-text, #f2f6f6)",
                fontSize: "14px",
              }}
            />
            {searchText ? (
              <button
                type="button"
                onClick={handleClearSearch}
                style={{
                  position: "absolute",
                  right: "12px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "transparent",
                  border: "none",
                  color: "var(--ui-muted, #879091)",
                  cursor: "pointer",
                  fontSize: "16px",
                  lineHeight: 1,
                }}
                title="Clear search"
              >
                ✕
              </button>
            ) : null}
          </div>

          <button
            type="submit"
            className="primary-button"
            style={{
              width: "auto",
              marginTop: 0,
              padding: "12px 24px",
              borderRadius: "10px",
            }}
          >
            Search
          </button>
        </form>
      </div>

      {/* ── Status Pills (Requirement 45) ────────────────────────── */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "18px" }}>
        {["", "PENDING", "APPROVED", "REJECTED", "WITHDRAWN"].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => updateParam("status", st)}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              fontSize: "12px",
              fontWeight: "700",
              letterSpacing: "0.5px",
              textTransform: "uppercase",
              border:
                statusParam === st
                  ? "1px solid var(--ui-accent, #28bdd2)"
                  : "1px solid var(--ui-line, rgba(255, 255, 255, 0.1))",
              background:
                statusParam === st
                  ? "rgba(40, 189, 210, 0.16)"
                  : "var(--ui-panel-raised, #202223)",
              color:
                statusParam === st
                  ? "var(--ui-accent, #28bdd2)"
                  : "var(--ui-soft, #b9c1c1)",
              cursor: "pointer",
              transition: "all 150ms ease",
            }}
          >
            {st ? st : "ALL STATUSES"}
          </button>
        ))}
      </div>

      {/* ── Secondary Filter Bar: Advisor, Course, Date (Requirement 45) ───── */}
      <div
        style={{
          display: "flex",
          gap: "12px",
          alignItems: "center",
          flexWrap: "wrap",
          padding: "14px 18px",
          background: "var(--ui-panel-raised, #202223)",
          border: "1px solid var(--ui-line, rgba(255, 255, 255, 0.1))",
          borderRadius: "10px",
          marginBottom: "22px",
        }}
      >
        <span style={{ fontSize: "12px", fontWeight: "700", color: "var(--ui-muted)", textTransform: "uppercase", letterSpacing: "0.5px" }}>
          Filters:
        </span>

        {/* Advisor Selector (Coordinator only) */}
        {isCoordinator && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <label htmlFor="filter-advisor" style={{ fontSize: "12px", color: "var(--ui-soft)" }}>
              Advisor:
            </label>
            <select
              id="filter-advisor"
              value={advisorParam}
              onChange={(e) => updateParam("advisor", e.target.value)}
              style={{
                background: "var(--ui-bg, #101112)",
                color: "var(--ui-text, #f2f6f6)",
                border: "1px solid var(--ui-line, rgba(255, 255, 255, 0.15))",
                borderRadius: "6px",
                padding: "6px 10px",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              <option value="">All Advisors</option>
              {filterOptions.advisors.map((adv) => (
                <option key={adv.id} value={adv.id}>
                  {adv.fullName}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Course Selector */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <label htmlFor="filter-course" style={{ fontSize: "12px", color: "var(--ui-soft)" }}>
            Course:
          </label>
          <select
            id="filter-course"
            value={courseParam}
            onChange={(e) => updateParam("course", e.target.value)}
            style={{
              background: "var(--ui-bg, #101112)",
              color: "var(--ui-text, #f2f6f6)",
              border: "1px solid var(--ui-line, rgba(255, 255, 255, 0.15))",
              borderRadius: "6px",
              padding: "6px 10px",
              fontSize: "12px",
              cursor: "pointer",
              maxWidth: "200px",
            }}
          >
            <option value="">All Courses</option>
            {filterOptions.courses.map((crs) => (
              <option key={crs.id} value={crs.code}>
                {crs.code} - {crs.name}
              </option>
            ))}
          </select>
        </div>

        {/* Submission Date Selector */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <label htmlFor="filter-date" style={{ fontSize: "12px", color: "var(--ui-soft)" }}>
            Submitted on:
          </label>
          <input
            id="filter-date"
            type="date"
            value={submissionDateParam}
            onChange={(e) => updateParam("submissionDate", e.target.value)}
            style={{
              background: "var(--ui-bg, #101112)",
              color: "var(--ui-text, #f2f6f6)",
              border: "1px solid var(--ui-line, rgba(255, 255, 255, 0.15))",
              borderRadius: "6px",
              padding: "5px 8px",
              fontSize: "12px",
              cursor: "pointer",
            }}
          />
        </div>

        {/* Reset All Filters button */}
        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetAllFilters}
            style={{
              marginLeft: "auto",
              background: "rgba(239, 68, 68, 0.12)",
              border: "1px solid rgba(239, 68, 68, 0.3)",
              color: "#fca5a5",
              borderRadius: "6px",
              padding: "6px 12px",
              fontSize: "12px",
              fontWeight: "600",
              cursor: "pointer",
            }}
          >
            Clear all filters ✕
          </button>
        )}
      </div>

      {comparisonId && <SlotComparison key={comparisonId} requestId={comparisonId} onClose={() => setComparisonId(null)} />}

      {canCompare && selectedRequestId ? (
        <SlotChangeRequestDetails
          requestId={selectedRequestId}
          onClose={closeDetails}
          onDecided={() => setListReload((value) => value + 1)}
        />
      ) : null}

      {error ? (
        <div className="feedback feedback-error" role="alert" style={{ marginBottom: "20px" }}>
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="loading-state">
          <span>Loading slot-change requests...</span>
        </div>
      ) : requests.length === 0 ? (
        <div className="empty-state">
          <p>No slot-change requests found matching your query or filters.</p>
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
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--ui-line)" }}>
            <span style={{ fontSize: "12px", color: "var(--ui-muted)", textTransform: "uppercase", letterSpacing: "1px", fontWeight: "700" }}>
              Showing {requests.length} Request(s)
            </span>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--ui-line)", color: "var(--ui-muted)", fontSize: "11px", letterSpacing: "0.8px", textTransform: "uppercase" }}>
                  <th style={{ padding: "14px 18px" }}>Student</th>
                  <th style={{ padding: "14px 18px" }}>Course</th>
                  <th style={{ padding: "14px 18px" }}>Component</th>
                  <th style={{ padding: "14px 18px" }}>Current Slot</th>
                  <th style={{ padding: "14px 18px" }}>Preference Note</th>
                  <th style={{ padding: "14px 18px" }}>Status</th>
                  <th style={{ padding: "14px 18px" }}>Submitted</th>
                  {canCompare && <th style={{ padding: "14px 18px" }}>Comparison</th>}
                  {canCompare && <th style={{ padding: "14px 18px" }}>Details</th>}
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => {
                  const badgeStyle = STATUS_BADGE_STYLES[r.status] || {
                    background: "rgba(255, 255, 255, 0.1)",
                    color: "#fff",
                  };
                  return (
                    <tr
                      key={r.id}
                      className={r.id === selectedRequestId ? "is-selected" : undefined}
                      aria-selected={r.id === selectedRequestId}
                      style={{
                        borderBottom: "1px solid var(--ui-line)",
                        transition: "background 150ms ease",
                        background: r.id === selectedRequestId ? "var(--ui-panel-raised, rgba(71, 114, 217, .08))" : undefined,
                      }}
                    >
                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ fontWeight: "700", color: "var(--ui-text)" }}>
                          {r.student.fullName}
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
                            {r.student.studentId}
                          </span>
                          <span style={{ fontSize: "11px", color: "var(--ui-muted)" }}>
                            {r.student.major} · Sem {r.student.currentSemester}
                          </span>
                        </div>
                      </td>

                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ fontWeight: "700", color: "var(--ui-text)" }}>
                          {r.course.code}
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--ui-soft)" }}>
                          {r.course.name}
                        </div>
                      </td>

                      <td style={{ padding: "14px 18px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: "700",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            background: "rgba(255, 255, 255, 0.06)",
                            color: "var(--ui-soft)",
                          }}
                        >
                          {r.componentType}
                        </span>
                      </td>

                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ color: "var(--ui-text)", fontWeight: "600" }}>
                          Group {r.currentSlot.groupNumber || "—"} ({r.currentSlot.day})
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--ui-muted)" }}>
                          {r.currentSlot.startTime}-{r.currentSlot.endTime} · Room {r.currentSlot.room}
                        </div>
                      </td>

                      <td style={{ padding: "14px 18px", maxWidth: "240px" }}>
                        <div
                          style={{
                            color: r.preferenceNote ? "var(--ui-soft)" : "var(--ui-muted)",
                            fontStyle: r.preferenceNote ? "normal" : "italic",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={r.preferenceNote}
                        >
                          {r.preferenceNote || "No preference note"}
                        </div>
                        {r.responseNote && (
                          <div
                            style={{
                              marginTop: "4px",
                              fontSize: "11px",
                              color: "var(--ui-accent)",
                            }}
                          >
                            Staff response: {r.responseNote}
                          </div>
                        )}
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
                          {r.status}
                        </span>
                      </td>

                      <td style={{ padding: "14px 18px", color: "var(--ui-muted)", fontSize: "12px", whiteSpace: "nowrap" }}>
                        {r.submittedAt ? new Date(r.submittedAt).toLocaleDateString() : "—"}
                      </td>
                      {canCompare && <td style={{ padding: "14px 18px" }}>
                        <button type="button" className="secondary-button" onClick={() => setComparisonId(r.id)}
                          aria-label={`Compare alternatives for ${r.student.studentId} ${r.course.code} ${r.componentType}`}>
                          Compare alternatives
                        </button>
                      </td>}
                      {canCompare && <td style={{ padding: "14px 18px" }}>
                        <button type="button" className={r.status === "PENDING" ? "primary-button slot-change-open-button" : "secondary-button"}
                          onClick={() => openDetails(r.id)}
                          aria-label={`Open details for ${r.student.studentId} ${r.course.code} ${r.componentType} request`}>
                          {r.status === "PENDING" ? "Review" : "View details"}
                        </button>
                      </td>}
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
