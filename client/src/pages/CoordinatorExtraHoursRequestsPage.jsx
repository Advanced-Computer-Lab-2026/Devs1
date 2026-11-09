import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import {
  decideCoordinatorExtraHoursRequest,
  listCoordinatorExtraHoursRequests,
} from "../api/coordinatorApi";
import AppPageShell from "./AppPageShell";
import CoordinatorExtraHoursRequestDetails from "./CoordinatorExtraHoursRequestDetails";
import "./coordinator.css";

const initialFilters = {
  studentId: "",
  requestingAdvisor: "",
  decisionStatus: "",
  settlementOption: "",
  settlementStatus: "",
};

const formatStatus = (value) => value ? value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Not selected";
const formatDate = (value) => value ? new Date(value).toLocaleString() : "—";
const requestDetailsKey = (request) => JSON.stringify({
  student: request.student ? [request.student.studentId, request.student.fullName] : null,
  requestingAdvisor: request.requestingAdvisor ? [request.requestingAdvisor.fullName, request.requestingAdvisor.email] : null,
  academicTerm: request.academicTerm ? [request.academicTerm.season, request.academicTerm.academicYear] : null,
  requestedItems: [...(request.requestedItems || [])]
    .map((item) => [item.courseCode, item.courseName, item.requestedHours, item.pricingCategory, item.pricePerHour, item.subtotal])
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  totalRequestedHours: request.totalRequestedHours,
  totalCost: request.totalCost,
  bachelorProjectCompanion: request.bachelorProjectCompanion,
  eligibility: request.eligibility ? {
    academicStanding: request.eligibility.academicStanding,
    probationStudent: request.eligibility.probationStudent,
    graduatingWithinOneYear: request.eligibility.graduatingWithinOneYear,
    currentCreditHours: request.eligibility.currentCreditHours,
    resultingCreditHours: request.eligibility.resultingCreditHours,
    maximumCreditHours: request.eligibility.maximumCreditHours,
    eligible: request.eligibility.eligible,
    reasons: [...(request.eligibility.reasons || [])].sort(),
  } : null,
  decisionStatus: request.decisionStatus,
  decisionNote: request.decisionNote,
  settlementOption: request.settlementOption,
  settlementStatus: request.settlementStatus,
});

const deduplicateRequests = (requests) => {
  const seen = new Set();
  return requests.filter((request) => {
    const key = requestDetailsKey(request);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// Requirements 85-86: Coordinators search and filter Requirement 83 extra-hours requests.
export default function CoordinatorExtraHoursRequestsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [studentIdSearch, setStudentIdSearch] = useState("");
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [decisionRequest, setDecisionRequest] = useState(null);
  const [detailsRequest, setDetailsRequest] = useState(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [savingDecision, setSavingDecision] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ""));
        const response = await listCoordinatorExtraHoursRequests(params);
        if (id === requestId.current) {
          setRequests(response.data.requests || []);
          setMessage("");
        }
      } catch (error) {
        if (id === requestId.current) {
          setRequests([]);
          setMessage(getApiErrorMessage(error, "Unable to load extra-hours requests."));
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, filters.requestingAdvisor ? 250 : 0);

    return () => window.clearTimeout(timer);
  }, [filters, reloadKey]);

  const updateFilter = (event) => {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const openDecisionDialog = (request) => {
    setDecisionRequest(request);
    setDecisionNote("");
    setFeedback(null);
  };

  const closeDecisionDialog = () => {
    if (savingDecision) return;
    setDecisionRequest(null);
    setDecisionNote("");
  };

  const saveDecision = async (status) => {
    if (!decisionRequest || savingDecision || !decisionNote.trim()) return;
    setSavingDecision(true);
    setFeedback(null);
    try {
      const response = await decideCoordinatorExtraHoursRequest(
        decisionRequest.id,
        status,
        decisionNote.trim()
      );
      setFeedback({ type: "success", text: response.data.message });
      setDecisionRequest(null);
      setDecisionNote("");
      setReloadKey((current) => current + 1);
    } catch (error) {
      setFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to save the extra-hours decision."),
      });
    } finally {
      setSavingDecision(false);
    }
  };

  const displayedRequests = deduplicateRequests(requests);

  return (
    <AppPageShell
      eyebrow="COORDINATOR WORKSPACE"
      title="Extra-hours requests."
      description="Search requests by all or part of a student ID, and filter by the Advisor who submitted them, Coordinator decision, settlement option, or settlement status."
      backTo="/home"
      backLabel="Home"
      wide
    >
      <form className="admin-panel extra-hours-filters" aria-label="Extra-hours request filters" onSubmit={(event) => {
        event.preventDefault();
        if (!studentIdSearch.trim() && !filters.requestingAdvisor.trim()) {
          setSearchFeedback("To be able to filter requests, at least one filter should be filled");
          return;
        }
        setSearchFeedback("");
        setFilters((current) => ({ ...current, studentId: studentIdSearch }));
      }}>
        <label className="extra-hours-primary-filter">
          Student ID
          <input
            type="search"
            name="studentId"
            value={studentIdSearch}
            onChange={(event) => {
              setStudentIdSearch(event.target.value.trim());
              setSearchFeedback("");
            }}
            placeholder="e.g. 61- or 61-12345"
            pattern="[0-9\-]+"
            title="Enter all or part of a student ID using digits and hyphens."
            maxLength={8}
          />
        </label>
        <button className="extra-hours-clear-button" type="button" onClick={() => {
          setStudentIdSearch("");
          setFilters(initialFilters);
          setSearchFeedback("");
        }}>
          Clear filters
        </button>
        <label className="extra-hours-primary-filter">
          Requesting Advisor
          <input
            name="requestingAdvisor"
            value={filters.requestingAdvisor}
            onChange={(event) => {
              updateFilter(event);
              setSearchFeedback("");
            }}
            placeholder="Search name or GUC email"
            maxLength={120}
          />
        </label>
        <button
          className="extra-hours-more-button"
          type="button"
          aria-expanded={moreFiltersOpen}
          aria-controls="extra-hours-more-filters"
          onClick={() => setMoreFiltersOpen((open) => !open)}
        >
          More filters
        </button>
        <button className="extra-hours-search-button" type="submit">Search</button>
      </form>
      {searchFeedback ? <p className="extra-hours-filter-feedback" role="alert">{searchFeedback}</p> : null}

      {moreFiltersOpen ? (
        <div className="extra-hours-more-backdrop" onClick={() => setMoreFiltersOpen(false)}>
          <aside
            className="extra-hours-more-drawer"
            id="extra-hours-more-filters"
            role="dialog"
            aria-modal="true"
            aria-labelledby="extra-hours-more-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-header">
              <h2 className="panel-title" id="extra-hours-more-title">More filters</h2>
              <button className="extra-hours-drawer-close" type="button" onClick={() => setMoreFiltersOpen(false)} aria-label="Close more filters">×</button>
            </div>
            <label>
              Coordinator decision
              <select name="decisionStatus" value={filters.decisionStatus} onChange={updateFilter}>
                <option value="">All decisions</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </label>
            <label>
              Settlement option
              <select name="settlementOption" value={filters.settlementOption} onChange={updateFilter}>
                <option value="">All options</option>
                <option value="NOT_SELECTED">Not selected</option>
                <option value="WALLET">Wallet</option>
                <option value="GATEWAY">Payment gateway</option>
                <option value="DEFERRED">Next installment</option>
              </select>
            </label>
            <label>
              Settlement status
              <select name="settlementStatus" value={filters.settlementStatus} onChange={updateFilter}>
                <option value="">All settlement statuses</option>
                <option value="NONE">None</option>
                <option value="AWAITING_PAYMENT_CHOICE">Awaiting payment choice</option>
                <option value="PAID">Paid</option>
                <option value="DEFERRED_TO_NEXT_INSTALLMENT">Deferred to next installment</option>
                <option value="FAILED">Failed</option>
                <option value="CANCELLED">Cancelled</option>
                <option value="REFUNDED">Refunded</option>
              </select>
            </label>
          </aside>
        </div>
      ) : null}

      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {feedback ? (
        <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      ) : null}

      <section className="admin-panel table-panel coordinator-table-panel">
        <div className="directory-summary">
          <h2>Extra-hours requests</h2>
          <span>{loading ? "Loading…" : `${displayedRequests.length} requests`}</span>
        </div>
        {loading ? (
          <p className="admin-hint loading-indicator">Loading requests…</p>
        ) : message ? (
          <p className="admin-hint">Unable to display requests. Try searching again or clearing filters.</p>
        ) : displayedRequests.length === 0 ? (
          <p className="admin-hint">No extra-hours requests match these filters.</p>
        ) : (
          <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table extra-hours-request-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Requesting Advisor</th>
                  <th>Term</th>
                  <th>Requested courses</th>
                  <th>Eligibility</th>
                  <th>Cost</th>
                  <th>Decision</th>
                  <th>Settlement</th>
                  <th>Submitted</th>
                  <th>Action</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {displayedRequests.map((request) => (
                  <tr key={request.id}>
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
                      <span className="cell-primary">{request.requestingAdvisor?.fullName || "Advisor unavailable"}</span>
                      {request.requestingAdvisor?.email ? <span className="cell-secondary">{request.requestingAdvisor.email}</span> : null}
                    </td>
                    <td>{request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "—"}</td>
                    <td>
                      {request.requestedItems.map((item, index) => (
                        <span className="cell-secondary extra-hours-course-detail" key={`${item.courseCode}-${index}`}>
                          <strong>{item.courseCode}</strong> · {item.requestedHours} hrs × EGP {item.pricePerHour.toLocaleString()}/hr = EGP {item.subtotal.toLocaleString()}
                        </span>
                      ))}
                      <span className="cell-primary">{request.totalRequestedHours} hours total</span>
                    </td>
                    <td>
                      {request.eligibility ? (
                        <>
                          <span className="cell-primary">{request.eligibility.eligible ? "Eligible" : "Ineligible"}</span>
                          {request.bachelorProjectCompanion ? (
                            <span className="cell-secondary">With bachelor project (max 2 core + 2 humanities)</span>
                          ) : null}
                          <span className="cell-secondary">{request.eligibility.currentCreditHours} → {request.eligibility.resultingCreditHours} / {request.eligibility.maximumCreditHours} hours</span>
                          <span className="cell-secondary">{request.eligibility.probationStudent ? "Probation" : "Not on probation"}</span>
                          <span className="cell-secondary">{request.eligibility.graduatingWithinOneYear ? "Graduating within one year" : "Not graduating within one year"}</span>
                          {request.eligibility.reasons.map((reason) => <span className="cell-secondary" key={reason}>{formatStatus(reason)}</span>)}
                        </>
                      ) : <span className="cell-muted">Unavailable</span>}
                    </td>
                    <td>EGP {request.totalCost.toLocaleString()}</td>
                    <td>
                      <span className={`status-badge workflow-${request.decisionStatus.toLowerCase()}`}>
                        {formatStatus(request.decisionStatus)}
                      </span>
                      {request.decisionNote ? <span className="cell-secondary">{request.decisionNote}</span> : null}
                    </td>
                    <td>
                      <span className="cell-primary">{formatStatus(request.settlementStatus)}</span>
                      <span className="cell-secondary">Option: {formatStatus(request.settlementOption)}</span>
                    </td>
                    <td className="cell-nowrap">{formatDate(request.submittedAt)}</td>
                    <td>
                      {request.decisionStatus === "PENDING" ? (
                        <button className="secondary-button extra-hours-review-button" type="button" onClick={() => openDecisionDialog(request)}>
                          Review
                        </button>
                      ) : <span className="cell-muted">Decision recorded</span>}
                    </td>
                    <td>
                      <button className="secondary-button extra-hours-review-button" type="button" onClick={() => setDetailsRequest(request)}>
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

      <section className="admin-panel table-panel coordinator-table-panel extra-hours-card-panel" aria-label="Extra-hours requests">
        <div className="directory-summary">
          <h2>Extra-hours requests</h2>
          <span>{loading ? "Loading…" : `${displayedRequests.length} requests`}</span>
        </div>
        {loading ? (
          <p className="admin-hint loading-indicator">Loading requests…</p>
        ) : message ? (
          <p className="admin-hint">Unable to display requests. Try searching again or clearing filters.</p>
        ) : displayedRequests.length === 0 ? (
          <p className="admin-hint">No extra-hours requests match these filters.</p>
        ) : (
          <div className="extra-hours-request-card-grid">
            {displayedRequests.map((request) => (
              <button
                className="extra-hours-request-card"
                key={request.id}
                type="button"
                onClick={() => setDetailsRequest(request)}
                aria-label={`View request details for ${request.student?.fullName || "student unavailable"}, ${request.student?.studentId || "ID unavailable"}, ${request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "term unavailable"}`}
              >
                <span className="extra-hours-request-card-name">{request.student?.fullName || "Student unavailable"}</span>
                <span className="extra-hours-request-card-id">{request.student?.studentId || "ID unavailable"}</span>
                <span className="extra-hours-request-card-term">{request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "Term unavailable"}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <CoordinatorExtraHoursRequestDetails request={detailsRequest} onClose={() => setDetailsRequest(null)} />

      {decisionRequest ? (
        <div className="extra-hours-decision-overlay" onClick={closeDecisionDialog}>
          <section
            className="admin-panel extra-hours-decision-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="extra-hours-decision-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-header">
              <h2 className="panel-title" id="extra-hours-decision-title">Review extra-hours request</h2>
              <button className="secondary-button" type="button" onClick={closeDecisionDialog} disabled={savingDecision}>
                Close
              </button>
            </div>
            <p className="admin-hint">
              {decisionRequest.student?.fullName || "Student"} · {decisionRequest.totalRequestedHours} requested hours · EGP {decisionRequest.totalCost.toLocaleString()}
            </p>
            <p className="admin-hint">
              Approval confirms the displayed eligibility and itemized cost, then lets the student choose how to settle. It does not add courses to the schedule.
            </p>
            <label className="extra-hours-response-label" htmlFor="extra-hours-response-note">Response note (required)</label>
            <textarea
              id="extra-hours-response-note"
              className="extra-hours-response-note"
              value={decisionNote}
              onChange={(event) => setDecisionNote(event.target.value)}
              maxLength={2000}
              rows={5}
              required
              disabled={savingDecision}
            />
            {feedback?.type === "error" ? <p className="feedback feedback-error" role="alert">{feedback.text}</p> : null}
            <div className="extra-hours-decision-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => saveDecision("REJECTED")}
                disabled={savingDecision || !decisionNote.trim()}
              >
                {savingDecision ? "Saving…" : "Reject request"}
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => saveDecision("APPROVED")}
                disabled={savingDecision || !decisionNote.trim()}
              >
                {savingDecision ? "Saving…" : "Approve request"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </AppPageShell>
  );
}
