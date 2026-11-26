import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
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

const requestColumns = ["Student name", "Student ID", "Academic term", "Status", "Courses", "Requested hours", "Cost", "Submitted", "Actions"];
const decisionLabels = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };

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
  const [savingDecision, setSavingDecision] = useState(false);
  const [pendingDecision, setPendingDecision] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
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
    if (event.target.name === "studentId" && !/^[0-9-]*$/.test(event.target.value)) return;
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
    setPendingDecision(status);
    setSavingDecision(true);
    setFeedback(null);
    try {
      const response = await decideCoordinatorExtraHoursRequest(
        decisionRequest.id,
        status,
        decisionNote.trim()
      );
      operationToast.success({
        title: status === "APPROVED" ? "Extra-hours request approved" : "Extra-hours request rejected",
        description: response.data.message,
      });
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
  const requestFilters = (
    <div className="extra-hours-request-filters" aria-label="Extra-hours request filters">
      <label>
        Student ID
        <input name="studentId" value={filters.studentId} onChange={updateFilter}
          placeholder="98-10001" maxLength={8} inputMode="numeric" />
      </label>
      <label>
        Requesting Advisor
        <input
          name="requestingAdvisor"
          value={filters.requestingAdvisor}
          onChange={updateFilter}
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
      <button className="secondary-button action-text-button" type="button" onClick={() => setFilters(initialFilters)}>
        Clear filters
      </button>
    </div>
  );

  return (
    <>
      <AdvisingDirectoryLayout title="Extra-hours Requests" filters={requestFilters} busy={loading}
        onResetFilters={() => setFilters(initialFilters)}
        headerStudentCount={loading ? "Loading…" : `${displayedRequests.length} ${displayedRequests.length === 1 ? "request" : "requests"}`}
      >
        {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
        {feedback ? (
          <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
            {feedback.text}
          </p>
        ) : null}
        {loading && requests.length > 0 && <ContentSkeleton refreshing label="Refreshing extra-hours requests..." />}
        {loading && !requests.length ? (
          <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table advising-table" tableWrapClassName="advisor-plans-table-wrap" columns={requestColumns} label="Loading extra-hours requests..." />
        ) : message ? (
          <p className="admin-hint">Unable to display requests. Try searching again or clearing filters.</p>
        ) : displayedRequests.length === 0 ? (
          <p className="admin-hint">No extra-hours requests match these filters.</p>
        ) : (
          <div className="advisor-plans-table-wrap" role="group" aria-label="Extra-hours requests table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table advising-table" aria-labelledby="advisor-directory-heading">
              <thead>
                <tr>{requestColumns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
              </thead>
              <tbody>
                {displayedRequests.map((request) => (
                  <tr key={request.id}>
                    <td><strong>{request.student?.fullName || "Student unavailable"}</strong></td>
                    <td className="mono">{request.student?.studentId || "ID unavailable"}</td>
                    <td>{request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "Term unavailable"}</td>
                    <td>
                      <span className="extra-hours-request-status" data-status={request.decisionStatus}>
                        {decisionLabels[request.decisionStatus] || request.decisionStatus || "Status unavailable"}
                      </span>
                    </td>
                    <td>{request.requestedItems?.map((item) => item.courseCode).join(", ") || "—"}</td>
                    <td>{request.totalRequestedHours ?? "—"}</td>
                    <td>{request.totalCost == null ? "—" : `EGP ${request.totalCost.toLocaleString()}`}</td>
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
                className="secondary-button action-text-button"
                type="button"
                onClick={() => saveDecision("REJECTED")}
                disabled={savingDecision || !decisionNote.trim()}
              >
                {savingDecision && pendingDecision === "REJECTED" ? "Rejecting request..." : "Reject request"}
              </button>
              <button
                className="primary-button action-text-button"
                type="button"
                onClick={() => saveDecision("APPROVED")}
                disabled={savingDecision || !decisionNote.trim()}
              >
                {savingDecision && pendingDecision === "APPROVED" ? "Approving request..." : "Approve request"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
