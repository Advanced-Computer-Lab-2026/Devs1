import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getMyExtraHoursRequestsAwaitingChoice,
  saveMyExtraHoursSettlementChoice,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import { formatDateTime, seasonLabel } from "./advisingFormat";
import "./extraHoursSettlement.css";

const formatCurrency = (amount) =>
  `EGP ${Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const CHOICES = [
  { value: "PAY_NOW", label: "Pay now" },
  { value: "NEXT_INSTALLMENT", label: "Add to next university installment" },
];

export default function ExtraHoursSettlementChoicePage() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingRequestId, setSavingRequestId] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMyExtraHoursRequestsAwaitingChoice()
      .then((response) => {
        if (!cancelled) setRequests(response.data.requests || []);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load your approved extra-hours requests."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [attempt]);

  const handleChoose = async (request, settlementIntent) => {
    if (savingRequestId) return;
    setSavingRequestId(request.requestId);
    setFeedback(null);
    try {
      const response = await saveMyExtraHoursSettlementChoice(request.requestId, settlementIntent);
      setRequests((current) => current.map((item) =>
        item.requestId === request.requestId ? response.data.request : item
      ));
      setFeedback({
        type: "success",
        text: `${response.data.message} This records your preferred path only; it does not process a payment or add a charge.`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to save your settlement choice."),
      });
    } finally {
      setSavingRequestId("");
    }
  };

  return (
    <AppPageShell
      eyebrow="ADVISING STUDENT"
      title="Extra-hours requests"
      description="Choose whether you intend to pay an approved request now or add its amount to your next university installment."
      backTo="/home"
      backLabel="Home"
      actions={<Link className="secondary-button" to="/my/payment-history">Payment history</Link>}
    >
      {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p>
        <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
      </div> : null}
      {feedback ? (
        <p className={feedback.type === "error" ? "feedback feedback-error" : "feedback"}
          role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p>
      ) : null}
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading approved requests...</p> : null}
      {!loading && !message && requests.length === 0 ? (
        <section className="admin-panel">
          <p className="admin-hint">You have no approved extra-hours requests awaiting a settlement choice.</p>
        </section>
      ) : null}
      <div className="extra-hours-choice-list">
        {requests.map((request) => {
          const term = request.academicTerm;
          const saving = savingRequestId === request.requestId;
          return (
            <section className="admin-panel extra-hours-choice-card" key={request.requestId}>
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Extra-hours request</h2>
                  <p className="section-meta">
                    {term ? `${seasonLabel(term.season)} ${term.academicYear}` : "Academic term unavailable"}
                    {request.decidedAt ? ` · Approved ${formatDateTime(request.decidedAt)}` : ""}
                  </p>
                </div>
                <span className="status-badge workflow-awaiting_payment_choice">Awaiting payment choice</span>
              </div>
              <details className="request-row-details"><summary>Course and cost details</summary>
              <div className="extra-hours-choice-items">
                {request.requestedItems.map((item, index) => (
                  <div className="extra-hours-choice-item" key={`${request.requestId}-${item.courseId || index}`}>
                    <span><strong>{item.code}</strong>{item.name ? ` · ${item.name}` : ""}</span>
                    <span>{item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
                    <span>{formatCurrency(item.pricePerHour)} per hour</span>
                    <strong>{formatCurrency(item.subtotal)}</strong>
                  </div>
                ))}
              </div>
              {request.decisionNote ? <p className="detail-note">Coordinator note: {request.decisionNote}</p> : null}
              </details>
              <div className="extra-hours-choice-total">
                <span>{request.totalRequestedHours} extra hours</span>
                <strong>{formatCurrency(request.totalCost)}</strong>
              </div>
              <div className="extra-hours-choice-actions" aria-label="Choose a settlement path">
                {CHOICES.map((choice) => (
                  <button
                    className={request.settlementIntent === choice.value ? "primary-button" : "secondary-button"}
                    type="button"
                    key={choice.value}
                    disabled={Boolean(savingRequestId)}
                    aria-pressed={request.settlementIntent === choice.value}
                    onClick={() => handleChoose(request, choice.value)}
                  >
                    {saving ? "Saving choice..." : request.settlementIntent === choice.value ? `Selected: ${choice.label}` : choice.label}
                  </button>
                ))}
              </div>
              <p className="detail-note extra-hours-choice-note">
                Saving your preference does not make a payment. Your request remains awaiting payment choice until settlement is confirmed.
              </p>
            </section>
          );
        })}
      </div>
    </AppPageShell>
  );
}
