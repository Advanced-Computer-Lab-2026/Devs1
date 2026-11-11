import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import {
  decideCoordinatorExtraHoursRequest,
  listCoordinatorExtraHoursRequests,
} from "../api/coordinatorApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import CoordinatorExtraHoursRequestDetails from "./CoordinatorExtraHoursRequestDetails";
import "./coordinator.css";

const initialFilters = {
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

// Requirement 86: Coordinators filter Requirement 83 extra-hours requests.
export default function CoordinatorExtraHoursRequestsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [decisionRequest, setDecisionRequest] = useState(null);
  const [detailsRequest, setDetailsRequest] = useState(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [decisionNoteError, setDecisionNoteError] = useState("");
  const [savingDecision, setSavingDecision] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const requestId = useRef(0);
  const debounceNextSearch = useRef(false);
  const dialogRef = useRef(null);
  const decisionNoteInput = useRef(null);

  useEffect(() => {
    if (!decisionRequest) return undefined;
    const previouslyFocused = document.activeElement;
    const dialog = dialogRef.current;
    const closeButton = dialog.querySelector("[data-close-dialog]");
    closeButton.focus();
    const handleDialogKey = (event) => {
      if (event.key === "Escape" && !closeButton.disabled) {
        setDecisionRequest(null);
        setDecisionNote("");
        setDecisionNoteError("");
      }
      if (event.key !== "Tab") return;
      const controls = [...dialog.querySelectorAll("button:not(:disabled), textarea:not(:disabled), a[href], input:not(:disabled), select:not(:disabled)")];
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", handleDialogKey);
    return () => {
      document.removeEventListener("keydown", handleDialogKey);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [decisionRequest]);

  useEffect(() => {
    const id = ++requestId.current;
    const delay = debounceNextSearch.current ? 250 : 0;
    debounceNextSearch.current = false;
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
    }, delay);

    return () => { window.clearTimeout(timer); requestId.current += 1; };
  }, [filters, reloadKey]);

  const updateFilter = (event) => {
    debounceNextSearch.current = event.target.name === "requestingAdvisor" && event.target.value !== "";
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const openDecisionDialog = (request) => {
    setDecisionRequest(request);
    setDecisionNote("");
    setDecisionNoteError("");
    setFeedback(null);
  };

  const closeDecisionDialog = () => {
    if (savingDecision) return;
    setDecisionRequest(null);
    setDecisionNote("");
    setDecisionNoteError("");
  };

  const saveDecision = async (status) => {
    if (!decisionRequest || savingDecision || decisionRequest.decisionStatus !== "PENDING") return;
    if (!decisionNote.trim()) {
      setDecisionNoteError("Enter a response note before approving or rejecting this request.");
      decisionNoteInput.current?.focus();
      return;
    }
    setDecisionNoteError("");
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
      debounceNextSearch.current = false;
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
      title="Extra-hours requests"
      description="Review requested hours and costs, record a decision, and follow settlement progress."
      backTo="/home"
      backLabel="Home"
      wide
    >
      <div className="directory-toolbar">
        <div className="directory-search"><label>
          Search requesting advisor
          <input
            type="search"
            name="requestingAdvisor"
            value={filters.requestingAdvisor}
            onChange={updateFilter}
            placeholder="Search name or GUC email"
            maxLength={120}
          />
        </label></div>
        <FilterPanel activeCount={[filters.decisionStatus, filters.settlementOption, filters.settlementStatus].filter(Boolean).length}
          onReset={() => { debounceNextSearch.current = false; setFilters((current) => ({ ...initialFilters, requestingAdvisor: current.requestingAdvisor })); }}>
        <div className="coordinator-filters">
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
        </div>
        </FilterPanel>
      </div>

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
        ) : requests.length === 0 ? (
          <p className="admin-hint">No extra-hours requests match these filters.</p>
        ) : (
          <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table extra-hours-request-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Requesting Advisor</th>
                  <th>Request</th>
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
                    </td>
                    <td>
                      <span className="cell-primary">{request.totalRequestedHours} hours total</span>
                      <span className="cell-secondary">EGP {request.totalCost.toLocaleString()}</span>
                    </td>
                    <td>
                      <span className={`status-badge workflow-${request.decisionStatus.toLowerCase()}`}>
                        {formatStatus(request.decisionStatus)}
                      </span>
                    </td>
                    <td>
                      <span className="cell-primary">{formatStatus(request.settlementStatus)}</span>
                      <span className="cell-secondary">Option: {formatStatus(request.settlementOption)}</span>
                    </td>
                    <td className="cell-nowrap">{formatDate(request.submittedAt)}</td>
                    <td>
                      <button className="secondary-button extra-hours-review-button" type="button" onClick={() => openDecisionDialog(request)}>
                        {request.decisionStatus === "PENDING" ? "Review" : "Details"}
                      </button>
                    </td>
                    <td>
                      <button className="secondary-button extra-hours-review-button" type="button" aria-label={`Request details for ${request.student?.fullName || "student"}`} onClick={() => setDetailsRequest(request)}>
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CoordinatorExtraHoursRequestDetails request={detailsRequest} onClose={() => setDetailsRequest(null)} />

      {decisionRequest ? (
        <div className="extra-hours-decision-overlay" onClick={closeDecisionDialog}>
          <section
            ref={dialogRef}
            className="admin-panel extra-hours-decision-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="extra-hours-decision-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-header">
              <h2 className="panel-title" id="extra-hours-decision-title">{decisionRequest.decisionStatus === "PENDING" ? "Review extra-hours request" : "Extra-hours request details"}</h2>
              <button className="secondary-button" type="button" data-close-dialog onClick={closeDecisionDialog} disabled={savingDecision}>
                Close
              </button>
            </div>
            <p className="admin-hint">
              {decisionRequest.student?.fullName || "Student"} · {decisionRequest.totalRequestedHours} requested hours · EGP {decisionRequest.totalCost.toLocaleString()}
            </p>
            <p className="admin-hint">{decisionRequest.requestingAdvisor?.fullName || "Advisor unavailable"}{decisionRequest.requestingAdvisor?.email ? ` · ${decisionRequest.requestingAdvisor.email}` : ""}
              {decisionRequest.academicTerm ? ` · ${formatStatus(decisionRequest.academicTerm.season)} ${decisionRequest.academicTerm.academicYear}` : ""}</p>
            <div className="coordinator-table-scroll">
              <table className="group-table"><caption>Requested courses and costs</caption>
                <thead><tr><th scope="col">Course</th><th scope="col">Hours</th><th scope="col">Price per hour</th><th scope="col">Subtotal</th></tr></thead>
                <tbody>{decisionRequest.requestedItems.map((item, index) => <tr key={`${item.courseCode}-${index}`}>
                  <td>{item.courseCode}</td><td>{item.requestedHours}</td><td>EGP {item.pricePerHour.toLocaleString()}</td><td>EGP {item.subtotal.toLocaleString()}</td>
                </tr>)}</tbody>
              </table>
            </div>
            {decisionRequest.eligibility ? <div className="request-eligibility-summary">
              <p><strong>{decisionRequest.eligibility.eligible ? "Eligible" : "Ineligible"}</strong> · {decisionRequest.eligibility.currentCreditHours} → {decisionRequest.eligibility.resultingCreditHours} / {decisionRequest.eligibility.maximumCreditHours} hours</p>
              <p>{decisionRequest.eligibility.probationStudent ? "Probation" : "Not on probation"} · {decisionRequest.eligibility.graduatingWithinOneYear ? "Graduating within one year" : "Not graduating within one year"}</p>
              {decisionRequest.bachelorProjectCompanion ? <p>With bachelor project: up to two core and two humanities courses.</p> : null}
              {decisionRequest.eligibility.reasons.map((reason) => <p key={reason}>{formatStatus(reason)}</p>)}
            </div> : <p className="admin-hint">Eligibility information is unavailable.</p>}
            {decisionRequest.decisionStatus === "PENDING" ? <>
            <p className="admin-hint">
              Approval confirms the displayed eligibility and itemized cost, then lets the student choose how to settle. It does not add courses to the schedule.
            </p>
            <label className="extra-hours-response-label" htmlFor="extra-hours-response-note">Response note (required)</label>
            <textarea
              ref={decisionNoteInput}
              id="extra-hours-response-note"
              className="extra-hours-response-note"
              value={decisionNote}
              onChange={(event) => { setDecisionNote(event.target.value); setDecisionNoteError(""); }}
              maxLength={2000}
              rows={5}
              required
              disabled={savingDecision}
              aria-invalid={decisionNoteError ? true : undefined}
              aria-describedby={decisionNoteError ? "extra-hours-response-note-error" : undefined}
            />
            {decisionNoteError ? <p id="extra-hours-response-note-error" className="feedback feedback-error" role="alert">{decisionNoteError}</p> : null}
            {feedback?.type === "error" ? <p className="feedback feedback-error" role="alert">{feedback.text}</p> : null}
            <div className="extra-hours-decision-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => saveDecision("REJECTED")}
                disabled={savingDecision}
              >
                {savingDecision ? "Saving…" : "Reject request"}
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => saveDecision("APPROVED")}
                disabled={savingDecision}
              >
                {savingDecision ? "Saving…" : "Approve request"}
              </button>
            </div>
            </> : <p className="admin-hint"><strong>{formatStatus(decisionRequest.decisionStatus)}</strong>{decisionRequest.decisionNote ? ` · ${decisionRequest.decisionNote}` : ""}</p>}
          </section>
        </div>
      ) : null}
    </AppPageShell>
  );
}
