import { useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import {
  decideCoordinatorExtraHoursRequest,
  listCoordinatorExtraHoursRequests,
} from "../api/coordinatorApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import "./courseOffering.css";
import "./advising.css";
import CoordinatorExtraHoursRequestDetails from "./CoordinatorExtraHoursRequestDetails";
import "./coordinator.css";
import "./coordinatorExtraHoursRequests.css";

const initialFilters = {
  studentId: "",
  requestingAdvisor: "",
  decisionStatus: "",
  settlementOption: "",
  settlementStatus: "",
};

const requestColumns = ["Student name", "Student ID", "Academic term", "Status", "Requested hours", "Submitted", "Actions"];
const decisionLabels = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };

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

  const requestFilters = (
    <form className="extra-hours-request-filters" aria-label="Extra-hours request filters" onSubmit={(event) => {
      event.preventDefault();
      if (!studentIdSearch.trim() && !filters.requestingAdvisor.trim()) {
        setSearchFeedback("To be able to filter requests, at least one filter should be filled");
        return;
      }
      setSearchFeedback("");
      setFilters((current) => ({ ...current, studentId: studentIdSearch }));
    }}>
      <label>
        Student ID
        <input
          type="search"
          name="studentId"
          value={studentIdSearch}
          onChange={(event) => {
            setStudentIdSearch(event.target.value.trim());
            setSearchFeedback("");
          }}
          placeholder="e.g. 64-12345"
          pattern="[0-9]{2}-[0-9]{5}"
          title="Enter a full student ID in XX-XXXXX format."
          maxLength={8}
        />
      </label>
      <label>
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
      {searchFeedback && <p className="feedback feedback-error" role="alert">{searchFeedback}</p>}
      <div className="coordinator-filter-actions">
        <button className="advisor-plan-action" type="submit">Search</button>
        <button className="secondary-button" type="button" onClick={() => {
          setStudentIdSearch("");
          setFilters(initialFilters);
          setSearchFeedback("");
        }}>
          Clear filters
        </button>
      </div>
    </form>
  );

  return (
    <>
      <AdvisingDirectoryLayout title="Extra-hours Requests" filters={requestFilters} busy={loading}
        headerStudentCount={loading ? "Loading…" : `${requests.length} ${requests.length === 1 ? "request" : "requests"}`}
      >
        {/* <p className="admin-hint extra-hours-request-description">Search requests by a full student ID, and filter by the Advisor who submitted them, Coordinator decision, settlement option, or settlement status.</p> */}
        {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
        {feedback ? (
          <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
            {feedback.text}
          </p>
        ) : null}
        {loading ? (
          <p className="admin-hint loading-indicator">Loading requests…</p>
        ) : message ? (
          <p className="admin-hint">Unable to display requests. Try searching again or clearing filters.</p>
        ) : requests.length === 0 ? (
          <p className="admin-hint">No extra-hours requests match these filters.</p>
        ) : (
          <div className="advisor-plans-table-wrap" role="group" aria-label="Extra-hours requests table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table advising-table" aria-labelledby="advisor-directory-heading">
              <thead>
                <tr>{requestColumns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id}>
                    <td><strong>{request.student?.fullName || "Student unavailable"}</strong></td>
                    <td className="mono">{request.student?.studentId || "ID unavailable"}</td>
                    <td>{request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "Term unavailable"}</td>
                    <td>
                      <span className="extra-hours-request-status" data-status={request.decisionStatus}>
                        {decisionLabels[request.decisionStatus] || request.decisionStatus || "Status unavailable"}
                      </span>
                    </td>
                    <td>{request.totalRequestedHours ?? "—"}</td>
                    <td>
                      {request.submittedAt ? (
                        <time dateTime={request.submittedAt}>
                          {new Date(request.submittedAt).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "Africa/Cairo" })}
                        </time>
                      ) : "—"}
                    </td>
                    <td>
                      <div className="extra-hours-request-actions">
                        <button className="advisor-plan-action" type="button" onClick={() => setDetailsRequest(request)}
                          aria-label={`View request details for ${request.student?.fullName || "student unavailable"}, ${request.student?.studentId || "ID unavailable"}, ${request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "term unavailable"}`}>
                          View details
                        </button>
                        {request.decisionStatus === "PENDING" && (
                          <button className="advisor-plan-action" type="button" onClick={() => openDecisionDialog(request)}
                            aria-label={`Review request for ${request.student?.fullName || "student unavailable"}`}>
                            Review
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                <tr className="advisor-plans-grid-fill" aria-hidden="true">
                  {requestColumns.map((column) => <td key={column} />)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </AdvisingDirectoryLayout>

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
    </>
  );
}
