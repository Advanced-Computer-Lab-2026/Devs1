import { Link } from "react-router-dom";
import { coursePricePerHour, formatDateTime, seasonLabel } from "./advisingFormat";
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

export default function ExtraHoursRequestDetails({ request, studentView = true, canWithdraw = false, withdrawingId = "", onWithdraw }) {
  return (
    <article className="extra-hours-history-card">
      <div className="extra-hours-history-card-heading">
        <div>
          <h3>Extra-hours request</h3>
          <p className="section-meta">
            {request.academicTerm ? `${seasonLabel(request.academicTerm.season)} ${request.academicTerm.academicYear}` : "Academic term unavailable"}
            {request.submittedAt ? ` · Submitted ${formatDateTime(request.submittedAt)}` : ""}
          </p>
        </div>
        <span className={`status-badge extra-hours-history-status status-${request.settlement.status?.toLowerCase() || "none"}`}>
          {request.settlement.label}
        </span>
      </div>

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
          <span>
            <strong>{item.code}</strong>{item.name ? ` · ${item.name}` : ""} · {item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}
            <small>Price Per Hour: {coursePricePerHour(item) === null ? "Unavailable" : money(coursePricePerHour(item))}</small>
          </span>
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
          <button className="secondary-button" type="button" disabled={Boolean(withdrawingId)} onClick={() => onWithdraw(request)}>
            {withdrawingId === request.requestId ? "Withdrawing..." : "Withdraw request"}
          </button>
        ) : null}
      </div>
    </article>
  );
}
