import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listMandatoryCourseRemovalRequests } from "../api/coordinatorApi";
import AppPageShell from "./AppPageShell";
import MandatoryRemovalRequestDetails from "./MandatoryRemovalRequestDetails";
import "./coordinator.css";

const initialFilters = { search: "", advisor: "", status: "", submittedFrom: "", submittedTo: "" };
const STATUS_LABELS = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };
const formatDate = (value) => value ? new Date(value).toLocaleString() : "—";

// Date inputs give local calendar days; send their full local-time range.
const startOfDay = (value) => new Date(`${value}T00:00:00`).toISOString();
const endOfDay = (value) => new Date(`${value}T23:59:59.999`).toISOString();

// Requirements 65-67: Coordinators list mandatory-course removal requests,
// search them by student ID, course code or Advisor name/GUC email, and filter
// them by Advisor, status and submission date. Requirement 68: selecting a
// result opens its details without losing the search or filters.
export default function CoordinatorMandatoryRemovalRequestsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [requests, setRequests] = useState([]);
  const [total, setTotal] = useState(0);
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const requestId = useRef(0);
  const invalidRange = Boolean(filters.submittedFrom && filters.submittedTo && filters.submittedTo < filters.submittedFrom);

  useEffect(() => {
    if (invalidRange) return undefined;
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = {
          ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
          ...(filters.advisor ? { advisor: filters.advisor } : {}),
          ...(filters.status ? { status: filters.status } : {}),
          ...(filters.submittedFrom ? { submittedFrom: startOfDay(filters.submittedFrom) } : {}),
          ...(filters.submittedTo ? { submittedTo: endOfDay(filters.submittedTo) } : {}),
        };
        const response = await listMandatoryCourseRemovalRequests(params);
        if (id === requestId.current) {
          setRequests(response.data.requests || []);
          setTotal(response.data.total || 0);
          setAdvisors(response.data.filterOptions?.advisors || []);
          setMessage("");
        }
      } catch (error) {
        if (id === requestId.current) {
          setMessage(getApiErrorMessage(error, "Unable to load mandatory-course removal requests."));
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, filters.search ? 250 : 0);

    return () => window.clearTimeout(timer);
  }, [filters, invalidRange, reloadKey]);

  const updateFilter = (event) => {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  return (
    <AppPageShell
      eyebrow="COORDINATOR WORKSPACE"
      title="Mandatory-course removal requests."
      description="Review the removals Advisors have requested. Search by student ID, course code or Advisor, and filter by Advisor, status or submission date."
      backTo="/home"
      backLabel="Home"
      wide
    >
      <section className="admin-panel extra-hours-filters" aria-label="Removal request search and filters">
        <label className="coordinator-search">
          Search
          <input
            name="search"
            type="search"
            value={filters.search}
            onChange={updateFilter}
            placeholder="Student ID, course code, Advisor name or GUC email"
            maxLength={100}
          />
        </label>
        <label>
          Advisor
          <select name="advisor" value={filters.advisor} onChange={updateFilter}>
            <option value="">All Advisors</option>
            {advisors.map((advisor) => (
              <option key={advisor.id} value={advisor.id}>{advisor.fullName} ({advisor.email})</option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select name="status" value={filters.status} onChange={updateFilter}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          Submitted from
          <input name="submittedFrom" type="date" value={filters.submittedFrom} onChange={updateFilter} />
        </label>
        <label>
          Submitted to
          <input name="submittedTo" type="date" value={filters.submittedTo} min={filters.submittedFrom || undefined}
            onChange={updateFilter} />
        </label>
        <button className="secondary-button extra-hours-reset" type="button" onClick={() => setFilters(initialFilters)}>
          Clear filters
        </button>
      </section>

      {invalidRange ? (
        <p className="feedback feedback-error" role="alert">The submission end date must not be before the start date.</p>
      ) : null}
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}

      <section className="admin-panel table-panel coordinator-table-panel">
        <div className="directory-summary">
          <h2>Removal requests</h2>
          <span>{loading ? "Loading…" : `${requests.length} of ${total} requests`}</span>
        </div>
        {loading ? (
          <p className="admin-hint loading-indicator">Loading requests…</p>
        ) : requests.length === 0 ? (
          <p className="admin-hint">
            {total === 0 ? "No mandatory-course removal requests have been submitted." : "No removal requests match this search and these filters."}
          </p>
        ) : (
          <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table removal-request-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Course</th>
                  <th>Advisor</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id} className={request.id === selectedId ? "is-selected" : undefined}>
                    <td>
                      {request.student ? (
                        <>
                          <Link className="cell-primary extra-hours-student-link" to={`/advising/students/${encodeURIComponent(request.student.studentId)}`}>
                            {request.student.fullName}
                          </Link>
                          <span className="cell-secondary mono">{request.student.studentId}</span>
                        </>
                      ) : <span className="cell-muted">Student unavailable</span>}
                    </td>
                    <td>
                      {request.course ? (
                        <>
                          <span className="cell-primary mono">{request.course.code}</span>
                          <span className="cell-secondary">{request.course.name}</span>
                        </>
                      ) : <span className="cell-muted">Course unavailable</span>}
                    </td>
                    <td>
                      <span className="cell-primary">{request.advisor?.fullName || "Advisor unavailable"}</span>
                      {request.advisor?.email ? <span className="cell-secondary">{request.advisor.email}</span> : null}
                    </td>
                    <td className="removal-request-reason">
                      <span className="cell-primary">{request.reasonTypeLabel}</span>
                      <span className="cell-secondary">{request.reason}</span>
                    </td>
                    <td>
                      <span className={`status-badge removal-status-${request.status.toLowerCase()}`}>
                        {STATUS_LABELS[request.status] || request.status}
                      </span>
                      {request.status !== "PENDING" ? (
                        <>
                          {request.responseNote ? <span className="cell-secondary">{request.responseNote}</span> : null}
                          <span className="cell-secondary">
                            {request.decidedBy ? `${request.decidedBy} · ` : ""}{formatDate(request.decidedAt)}
                          </span>
                        </>
                      ) : null}
                    </td>
                    <td className="cell-nowrap">{formatDate(request.submittedAt)}</td>
                    <td>
                      <button className="secondary-button extra-hours-review-button" type="button"
                        aria-label={`View details of the ${request.course?.code || "course"} removal request for ${request.student?.studentId || "this student"}`}
                        onClick={() => setSelectedId(request.id)}>
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {selectedId ? (
        <MandatoryRemovalRequestDetails requestId={selectedId} onClose={() => setSelectedId("")}
          onDecided={() => setReloadKey((value) => value + 1)} />
      ) : null}
    </AppPageShell>
  );
}
