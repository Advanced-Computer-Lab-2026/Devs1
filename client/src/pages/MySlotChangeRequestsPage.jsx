import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getMySlotChangeRequests, withdrawSlotChangeRequest, getSlotChangeErrorMessage } from "../api/slotChangeApi";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";

const label = (value) => value ? value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Unavailable";
const formatDateTime = (value) => {
  if (!value || Number.isNaN(new Date(value).getTime())) return "—";
  return new Date(value).toLocaleString();
};
const formatSlot = (slot) => slot ? `${slot.day || ""} ${slot.startTime || ""}–${slot.endTime || ""} · Room ${slot.room || "—"}`.trim() : "Not specified";

export default function MySlotChangeRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionFeedback, setActionFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [withdrawingId, setWithdrawingId] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMySlotChangeRequests()
      .then((response) => { if (!cancelled) setRequests(response.data.requests || []); })
      .catch((failure) => {
        if (!cancelled) setError(getSlotChangeErrorMessage(failure, "Unable to load your slot-change requests."));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  const handleWithdraw = async (requestId) => {
    if (withdrawingId) return;
    setWithdrawingId(requestId);
    setActionFeedback("");
    setActionError("");
    try {
      const response = await withdrawSlotChangeRequest(requestId);
      setActionFeedback(response.data?.message || "Slot-change request withdrawn successfully.");
      setRequests((current) => current.map((request) => request.id === requestId
        ? { ...request, status: "WITHDRAWN", withdrawnAt: response.data?.request?.withdrawnAt || new Date().toISOString() } : request));
    } catch (failure) {
      setActionError(getSlotChangeErrorMessage(failure, "Unable to withdraw this slot-change request."));
    } finally { setWithdrawingId(null); }
  };

  return <AppPageShell eyebrow="SCHEDULE" title="My slot-change requests"
    description="Follow your requests, read your advisor's response, and check approved changes."
    backTo="/my/schedule" backLabel="My schedule"
    actions={<Link className="secondary-button" to="/my/schedule">My schedule</Link>} wide>
    {actionFeedback ? <p className="feedback feedback-success" role="status">{actionFeedback}</p> : null}
    {actionError ? <p className="feedback feedback-error" role="alert">{actionError}</p> : null}
    <section className="admin-panel" aria-busy={loading}>
      <div className="directory-summary"><h2>Requests</h2><span>{requests.length} requests</span></div>
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading your requests...</p>
        : error ? <div className="feedback feedback-error" role="alert"><p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => { setError(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
        </div> : !requests.length ? <p className="admin-hint">You have not submitted any slot-change requests yet.</p>
          : <div className="coordinator-table-scroll"><table className="group-table advising-table">
            <thead><tr>{["Course", "Current slot", "Status", "Submitted", "Details", "Action"].map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
            <tbody>{requests.map((request) => <tr key={request.id}>
              <td><span className="cell-primary">{request.course?.code || "Course"}</span><span className="cell-secondary">{label(request.componentType)}</span></td>
              <td>{formatSlot(request.currentSlot)}</td>
              <td><span className={`status-badge workflow-${request.status.toLowerCase()}`}>{label(request.status)}</span>
                {request.status === "APPROVED" && request.approvedReplacementSlot ? <span className="cell-secondary">Approved: {formatSlot(request.approvedReplacementSlot)}</span> : null}
              </td>
              <td>{formatDateTime(request.submittedAt)}</td>
              <td><details className="request-row-details"><summary>Details</summary>
                <p><strong>{request.course?.name || request.course?.code || "Course"}</strong></p>
                <p><strong>Requested slot:</strong> {formatSlot(request.requestedReplacementSlot)}</p>
                {request.preferenceNote ? <p><strong>Preference note:</strong> {request.preferenceNote}</p> : null}
                {request.responseNote ? <p><strong>Advisor or coordinator response:</strong> {request.responseNote}</p> : null}
                {request.decidedAt ? <p>Decided {formatDateTime(request.decidedAt)}</p> : null}
                {request.withdrawnAt ? <p>Withdrawn {formatDateTime(request.withdrawnAt)}</p> : null}
              </details></td>
              <td>{request.status === "PENDING" ? <button type="button" className="secondary-button"
                disabled={Boolean(withdrawingId)} onClick={() => handleWithdraw(request.id)}>
                {withdrawingId === request.id ? "Withdrawing..." : "Withdraw request"}
              </button> : <span className="cell-muted">—</span>}</td>
            </tr>)}</tbody>
          </table></div>}
    </section>
  </AppPageShell>;
}
