import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { listSlotChangeRequests, getSlotChangeErrorMessage } from "../api/slotChangeApi";
import { useAuth } from "../context/useAuth";
import FilterPanel from "../components/FilterPanel";
import AppPageShell from "./AppPageShell";
import SlotChangeRequestDetails from "./SlotChangeRequestDetails";
import SlotComparison from "./SlotComparison";
import "./coordinator.css";

const filterKeys = ["status", "advisor", "course", "submissionDate"];
const statusLabel = (value) => value ? value.charAt(0) + value.slice(1).toLowerCase() : "Unavailable";
const emptyOptions = { advisors: [], courses: [], statuses: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"] };

export default function SlotChangeRequestsPage() {
  const { user } = useAuth();
  const isCoordinator = user?.role === "COORDINATOR" || user?.role === "ADMINISTRATOR";
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedRequestId = searchParams.get("request") || "";
  const [comparisonId, setComparisonId] = useState(null);
  const canCompare = ["ADVISOR", "COORDINATOR"].includes(user?.role);
  const searchParam = searchParams.get("search") || "";
  const [searchDraft, setSearchDraft] = useState({ source: searchParam, value: searchParam });
  const searchText = searchDraft.source === searchParam ? searchDraft.value : searchParam;
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const query = searchParams.toString();
  const key = `${query}:${attempt}`;

  useEffect(() => {
    let cancelled = false;
    const params = Object.fromEntries(
      ["search", ...filterKeys].map((name) => [name, new URLSearchParams(query).get(name)?.trim() || ""])
        .filter(([, value]) => value)
    );
    listSlotChangeRequests(params)
      .then((response) => { if (!cancelled) setResult({ key, data: response.data }); })
      .catch((error) => {
        if (!cancelled) setResult({ key, error: getSlotChangeErrorMessage(error, "Failed to load slot-change requests.") });
      });
    return () => { cancelled = true; };
  }, [query, key]);

  const loading = result?.key !== key;
  const requests = !loading ? result?.data?.requests || [] : [];
  const filterOptions = { ...emptyOptions, ...result?.data?.filterOptions };
  const error = !loading ? result?.error : "";
  const activeCount = filterKeys.filter((name) => searchParams.get(name)).length;
  const hasActiveFilters = Boolean(searchParam || activeCount);

  const updateParam = (name, value) => {
    const next = new URLSearchParams(searchParams);
    if (name !== "request") next.delete("request");
    if (value.trim()) next.set(name, value.trim());
    else next.delete(name);
    setSearchParams(next);
  };
  const resetFilters = () => {
    const next = new URLSearchParams(searchParams);
    filterKeys.forEach((name) => next.delete(name));
    setSearchParams(next);
  };
  const resetAll = () => {
    setSearchDraft({ source: "", value: "" });
    setSearchParams(new URLSearchParams());
  };

  return (
    <AppPageShell
      eyebrow="ADVISING OPERATIONS"
      title="Slot-change requests"
      description="Find student requests and review their current slot, preference, and response."
      backTo="/home"
      backLabel="Home"
      wide
    >
      <div className="directory-toolbar">
        <form className="directory-search" role="search" onSubmit={(event) => {
          event.preventDefault(); updateParam("search", searchText);
        }}>
          <label htmlFor="slot-change-search">Search requests
          <input id="slot-change-search" type="search" maxLength={100}
            placeholder="Student ID, name, or course code" value={searchText}
            onChange={(event) => setSearchDraft({ source: searchParam, value: event.target.value })} />
          </label>
          <button className="primary-button" type="submit">Search</button>
          {searchParam ? <button className="secondary-button" type="button" onClick={() => {
            setSearchDraft({ source: "", value: "" }); updateParam("search", "");
          }}>Clear search</button> : null}
        </form>
        <FilterPanel activeCount={activeCount} onReset={resetFilters}>
          <div className="coordinator-filters">
            <label htmlFor="filter-status">Status
              <select id="filter-status" value={searchParams.get("status") || ""}
                onChange={(event) => updateParam("status", event.target.value)}>
                <option value="">All statuses</option>
                {filterOptions.statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
              </select>
            </label>
            {isCoordinator ? <label htmlFor="filter-advisor">Advisor
              <select id="filter-advisor" value={searchParams.get("advisor") || ""}
                onChange={(event) => updateParam("advisor", event.target.value)}>
                <option value="">All advisors</option>
                {filterOptions.advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
              </select>
            </label> : null}
            <label htmlFor="filter-course">Course
              <select id="filter-course" value={searchParams.get("course") || ""}
                onChange={(event) => updateParam("course", event.target.value)}>
                <option value="">All courses</option>
                {filterOptions.courses.map((course) => <option key={course.id} value={course.code}>{course.code} — {course.name}</option>)}
              </select>
            </label>
            <label htmlFor="filter-date">Submitted on
              <input id="filter-date" type="date" value={searchParams.get("submissionDate") || ""}
                onChange={(event) => updateParam("submissionDate", event.target.value)} />
            </label>
          </div>
        </FilterPanel>
      </div>

      <section className="admin-panel table-panel coordinator-table-panel" aria-busy={loading}>
        <div className="directory-summary"><h2>Requests</h2><span aria-live="polite">{loading ? "Loading…" : `${requests.length} requests`}</span></div>
        {error ? <div className="feedback feedback-error" role="alert"><p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button>
        </div> : loading ? <p className="admin-hint loading-indicator" role="status">Loading slot-change requests…</p>
          : requests.length === 0 ? <div className="empty-state"><p>No slot-change requests match your search and filters.</p>
            {hasActiveFilters ? <button className="secondary-button" type="button" onClick={resetAll}>Clear search and filters</button> : null}
          </div> : <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table">
              <thead><tr>{["Student", "Course", "Current slot", "Status", "Submitted", "Details"].map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
              <tbody>{requests.map((request) => <tr key={request.id}>
                <td><span className="cell-primary">{request.student.fullName}</span><span className="cell-secondary mono">{request.student.studentId}</span></td>
                <td><span className="cell-primary">{request.course.code}</span><span className="cell-secondary">{statusLabel(request.componentType)}</span></td>
                <td><span className="cell-primary">{request.currentSlot.day} · {request.currentSlot.startTime}–{request.currentSlot.endTime}</span>
                  <span className="cell-secondary">Group {request.currentSlot.groupNumber || "—"} · Room {request.currentSlot.room}</span></td>
                <td><span className={`status-badge workflow-${request.status.toLowerCase()}`}>{statusLabel(request.status)}</span></td>
                <td className="cell-nowrap">{request.submittedAt ? new Date(request.submittedAt).toLocaleDateString() : "—"}</td>
                <td><div className="row-actions"><button className="secondary-button" type="button" aria-label={`Open details for ${request.student?.studentId} ${request.course?.code} ${request.componentType}`} onClick={() => updateParam("request", request.id)}>{request.status === "PENDING" ? "Review" : "Details"}</button>{canCompare && <button className="text-link" type="button" aria-label={`Compare alternatives for ${request.student?.studentId} ${request.course?.code} ${request.componentType}`} onClick={() => setComparisonId(request.id)}>Compare</button>}</div></td>
              </tr>)}</tbody>
            </table>
          </div>}
      </section>
      {selectedRequestId && <SlotChangeRequestDetails requestId={selectedRequestId} onClose={() => updateParam("request", "")} onDecided={() => setAttempt(value => value + 1)} />}
      {comparisonId && <SlotComparison requestId={comparisonId} onClose={() => setComparisonId(null)} />}
    </AppPageShell>
  );
}
