import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listCoordinatorExtraHoursRequests } from "../api/coordinatorApi";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";

const initialFilters = {
  requestingAdvisor: "",
  decisionStatus: "",
  settlementOption: "",
  settlementStatus: "",
};

const formatStatus = (value) => value ? value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Not selected";
const formatDate = (value) => value ? new Date(value).toLocaleString() : "—";

// Requirement 86: Coordinators filter the Requirement 83 extra-hours requests.
export default function CoordinatorExtraHoursRequestsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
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
          setMessage(getApiErrorMessage(error, "Unable to load extra-hours requests."));
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, filters.requestingAdvisor ? 250 : 0);

    return () => window.clearTimeout(timer);
  }, [filters]);

  const updateFilter = (event) => {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  return (
    <AppPageShell
      eyebrow="COORDINATOR WORKSPACE"
      title="Extra-hours requests."
      description="Review advising-student requests and filter by the Advisor who submitted them, Coordinator decision, settlement option, or settlement status."
      backTo="/home"
      backLabel="Home"
      wide
    >
      <section className="admin-panel extra-hours-filters" aria-label="Extra-hours request filters">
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
        <button className="secondary-button extra-hours-reset" type="button" onClick={() => setFilters(initialFilters)}>
          Clear filters
        </button>
      </section>

      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}

      <section className="admin-panel table-panel coordinator-table-panel">
        <div className="directory-summary">
          <h2>Extra-hours requests</h2>
          <span>{loading ? "Loading…" : `${requests.length} requests`}</span>
        </div>
        {loading ? (
          <p className="admin-hint loading-indicator">Loading requests…</p>
        ) : requests.length === 0 ? (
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
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppPageShell>
  );
}
