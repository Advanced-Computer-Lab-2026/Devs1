import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getAdvisingStudentExtraHoursRequestHistory,
  getMyExtraHoursRequestHistory,
  withdrawExtraHoursRequest,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { formatDateTime, seasonLabel } from "./advisingFormat";
import "./extraHoursRequestHistory.css";

const money = (value) => `EGP ${Number(value || 0).toLocaleString("en-US")}`;
const methodName = (value) => ({ WALLET: "Wallet", GATEWAY: "Payment gateway", DEFERRED: "Next installment" })[value] || value;
const historyText = (event) => {
  if (["COORDINATOR_DECISION", "RECORDED_DECISION"].includes(event.type)) {
    return `${event.label}: ${event.statusLabel}${event.actor || event.coordinator ? ` by ${event.actor || event.coordinator}` : ""}`;
  }
  if (event.type === "PAYMENT_ATTEMPT" || event.type === "PAYMENT_RECORD") {
    return `${event.label}${event.method ? ` · ${methodName(event.method)}` : ""}`;
  }
  return event.label;
};

export default function ExtraHoursRequestHistory({ studentId, canWithdraw = false, refreshVersion = 0 }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [actionMessage, setActionMessage] = useState(null);
  const [withdrawingId, setWithdrawingId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const studentView = !studentId;

  useEffect(() => {
    let cancelled = false;
    const load = studentView
      ? getMyExtraHoursRequestHistory
      : () => getAdvisingStudentExtraHoursRequestHistory(studentId);
    load()
      .then((response) => {
        if (!cancelled) {
          setRequests(response.data.requests || []);
          setMessage("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setRequests([]);
          setMessage(getApiErrorMessage(error, "Unable to load extra-hours request history."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [studentId, studentView, attempt, refreshVersion]);

  const refreshHistory = async () => {
    const response = studentView
      ? await getMyExtraHoursRequestHistory()
      : await getAdvisingStudentExtraHoursRequestHistory(studentId);
    setRequests(response.data.requests || []);
  };

  const withdraw = async (request) => {
    if (withdrawingId || !request.canWithdraw) return;
    setWithdrawingId(request.requestId);
    setActionMessage(null);
    try {
      await withdrawExtraHoursRequest(studentId, request.requestId);
      setActionMessage({ type: "success", text: "The pending request was withdrawn." });
      await refreshHistory();
    } catch (error) {
      setActionMessage({
        type: "error",
        text: getApiErrorMessage(error, "Unable to withdraw this extra-hours request."),
      });
      if (error.response?.status === 409) {
        try { await refreshHistory(); } catch { /* Keep the server error visible. */ }
      }
    } finally {
      setWithdrawingId("");
    }
  };

  return (
    <section className="admin-panel extra-hours-history" aria-labelledby={studentView ? "my-extra-hours-history-title" : "student-extra-hours-history-title"} aria-busy={loading}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" id={studentView ? "my-extra-hours-history-title" : "student-extra-hours-history-title"}>
            Extra-hours request history
          </h2>
          <p className="section-meta">Coordinator decisions and settlement status, newest requests first.</p>
        </div>
        <span className="section-meta">{requests.length} request{requests.length === 1 ? "" : "s"}</span>
      </div>

      {actionMessage ? <p className={`feedback feedback-${actionMessage.type}`} role={actionMessage.type === "error" ? "alert" : "status"}>{actionMessage.text}</p> : null}
      {loading ? <p className="admin-hint" role="status">Loading request history...</p> : null}
      {message ? <div className="extra-hours-history-error" role="alert">
        <p>{message}</p>
        <button className="secondary-button" type="button" onClick={() => {
          setLoading(true);
          setAttempt((current) => current + 1);
        }}>Try again</button>
      </div> : null}
      {!loading && !message && requests.length === 0 ? <p className="admin-hint">No extra-hours requests have been submitted for this student.</p> : null}

      {!loading && !message && requests.length > 0 ? (
        <div className="extra-hours-history-list">
          {requests.map((request) => (
            <details className="extra-hours-history-card" key={request.requestId}>
              <summary className="extra-hours-history-card-heading">
                <span className="extra-hours-history-identity">
                  <strong>Extra-hours request</strong>
                  <span className="section-meta">
                    {request.academicTerm ? `${seasonLabel(request.academicTerm.season)} ${request.academicTerm.academicYear}` : "Academic term unavailable"}
                    {request.submittedAt ? ` · ${formatDateTime(request.submittedAt)}` : ""}
                  </span>
                  <span className="extra-hours-history-request-status">{request.requestStatusLabel}</span>
                </span>
                <span className={`status-badge extra-hours-history-status status-${request.settlement.status?.toLowerCase() || "none"}`}>
                  {request.settlement.label}
                </span>
                <span className="extra-hours-history-totals">
                  <span>{request.totalRequestedHours} requested hour{request.totalRequestedHours === 1 ? "" : "s"}</span>
                  <strong>{money(request.totalCost)}</strong>
                </span>
                <span className="extra-hours-history-toggle">
                  <span className="extra-hours-history-expand">Expand details</span>
                  <span className="extra-hours-history-collapse">Collapse details</span>
                  <span className="extra-hours-history-chevron" aria-hidden="true">⌄</span>
                </span>
              </summary>

              <div className="extra-hours-history-detail">
              <dl className="extra-hours-history-summary">
                <div><dt>Request status</dt><dd>{request.requestStatusLabel}</dd></div>
                <div><dt>{request.decision.status === "PENDING" || request.decision.actorRole === "COORDINATOR" ? "Coordinator decision" : "Recorded decision"}</dt><dd>{request.decision.label}{request.decision.actor && request.decision.actorRole !== "COORDINATOR" ? ` by ${request.decision.actor}` : ""}</dd></div>
                <div><dt>Settlement status</dt><dd>{request.settlement.label}</dd></div>
                <div><dt>Requested hours</dt><dd>{request.totalRequestedHours}</dd></div>
                <div><dt>Request total</dt><dd>{money(request.totalCost)}</dd></div>
                {request.decision.date ? <div><dt>Decision date</dt><dd>{formatDateTime(request.decision.date)}</dd></div> : null}
                {request.requestStatus === "WITHDRAWN" && request.withdrawnAt ? <div><dt>Withdrawn</dt><dd>{formatDateTime(request.withdrawnAt)}</dd></div> : null}
              </dl>

              {request.decision.note ? <p className="detail-note">Coordinator note: {request.decision.note}</p> : null}
              {request.requestedItems?.length ? <ul className="extra-hours-history-courses">
                {request.requestedItems.map((item, index) => <li key={`${request.requestId}-${item.code}-${index}`}>
                  <span><strong>{item.code}</strong>{item.name ? ` · ${item.name}` : ""} · {item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
                  <span>{money(item.subtotal)}</span>
                </li>)}
              </ul> : null}

              <h4 className="extra-hours-history-subheading">Decision and status history</h4>
              <ol className="extra-hours-history-timeline">
                {(request.statusHistory || []).map((event, index) => (
                  <li key={`${event.type}-${event.date || "undated"}-${index}`}>
                    <span className="extra-hours-history-event">{historyText(event)}</span>
                    {event.amount !== undefined && event.amount !== null ? <span>{money(event.amount)}</span> : null}
                    {event.date ? <time dateTime={new Date(event.date).toISOString()}>{formatDateTime(event.date)}</time> : <span className="cell-muted">Date unavailable</span>}
                    {event.note ? <p>{event.note}</p> : null}
                  </li>
                ))}
              </ol>

              <div className="extra-hours-history-actions">
                {studentView && request.receiptType ? (
                  <Link className="secondary-button" to={`/my/extra-hours-requests/${encodeURIComponent(request.requestId)}/receipt`}>
                    {request.receiptType === "PAYMENT_RECEIPT" ? "View payment receipt" : "View deferred-payment confirmation"}
                  </Link>
                ) : null}
                {canWithdraw && request.canWithdraw ? (
                  <button className="secondary-button" type="button" disabled={Boolean(withdrawingId)} onClick={() => withdraw(request)}>
                    {withdrawingId === request.requestId ? "Withdrawing..." : "Withdraw request"}
                  </button>
                ) : null}
              </div>
              </div>
            </details>
          ))}
        </div>
      ) : null}
    </section>
  );
}
