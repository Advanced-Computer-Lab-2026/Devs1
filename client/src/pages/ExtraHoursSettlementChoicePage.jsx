import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getMyExtraHoursRequestsAwaitingChoice,
  payMyExtraHoursRequest,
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
  const [processingPaymentRequestId, setProcessingPaymentRequestId] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);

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
  }, []);

  const handleChoose = async (request, settlementIntent) => {
    if (savingRequestId || processingPaymentRequestId) return;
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

  const handlePayment = async (request, method) => {
    if (savingRequestId || processingPaymentRequestId) return;
    setProcessingPaymentRequestId(request.requestId);
    setFeedback(null);
    try {
      const response = await payMyExtraHoursRequest(request.requestId, method);
      setRequests((current) => current.filter((item) => item.requestId !== request.requestId));
      setFeedback({ type: "success", text: response.data.message });
    } catch (error) {
      setFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to complete the extra-hours payment."),
      });
    } finally {
      setProcessingPaymentRequestId("");
    }
  };

  return (
    <AppPageShell
      eyebrow="ADVISING STUDENT"
      title="Extra-hours requests."
      description="Choose whether you intend to pay an approved request now or add its amount to your next university installment."
      backTo="/home"
      backLabel="Home"
      actions={<Link className="secondary-button" to="/my/payment-history">View payment history</Link>}
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {feedback ? (
        <p className={feedback.type === "error" ? "feedback feedback-error" : "feedback"}
          role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p>
      ) : null}
      {loading ? <p className="admin-hint loading-indicator">Loading approved requests...</p> : null}
      {!loading && !message && requests.length === 0 ? (
        <section className="admin-panel">
          <p className="admin-hint">You have no approved extra-hours requests awaiting a settlement choice.</p>
        </section>
      ) : null}
      <div className="extra-hours-choice-list">
        {requests.map((request) => {
          const term = request.academicTerm;
          const saving = savingRequestId === request.requestId;
          const processingPayment = processingPaymentRequestId === request.requestId;
          const busy = Boolean(savingRequestId || processingPaymentRequestId);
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
                    disabled={busy}
                    aria-pressed={request.settlementIntent === choice.value}
                    onClick={() => handleChoose(request, choice.value)}
                  >
                    {saving ? "Saving choice..." : request.settlementIntent === choice.value ? `Selected: ${choice.label}` : choice.label}
                  </button>
                ))}
              </div>
              {request.settlementIntent === "PAY_NOW" ? (
                <div className="extra-hours-payment-methods" aria-label="Pay approved extra-hours request">
                  <p className="detail-note">Choose how to pay {formatCurrency(request.totalCost)}. The sandbox gateway does not request or store card numbers, CVVs, or gateway passwords.</p>
                  <div className="extra-hours-payment-method-actions">
                    <button
                      className="primary-button"
                      type="button"
                      disabled={busy}
                      onClick={() => handlePayment(request, "WALLET")}
                    >
                      {processingPayment ? "Processing payment..." : "Pay from wallet"}
                    </button>
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={busy}
                      onClick={() => handlePayment(request, "GATEWAY")}
                    >
                      {processingPayment ? "Processing payment..." : "Pay via sandbox gateway"}
                    </button>
                  </div>
                </div>
              ) : null}
              <p className="detail-note extra-hours-choice-note">
                Your request stays Awaiting Payment Choice until the selected path is confirmed. Saving a choice here does not charge your wallet, contact a payment gateway, add an installment charge, or activate courses.
              </p>
            </section>
          );
        })}
      </div>
    </AppPageShell>
  );
}
