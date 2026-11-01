import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getMyExtraHoursRequestsAwaitingChoice, simulateSandboxGatewayAttempt } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import { seasonLabel } from "./advisingFormat";
import "./extraHoursSettlement.css";

const formatCurrency = (amount) =>
  `EGP ${Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function ExtraHoursCardDemoPage() {
  const { requestId } = useParams();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [cardName, setCardName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [demoComplete, setDemoComplete] = useState(false);
  const [outcome, setOutcome] = useState("SUCCESS");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getMyExtraHoursRequestsAwaitingChoice()
      .then((response) => {
        if (cancelled) return;
        const found = (response.data.requests || []).find((item) => item.requestId === requestId);
        const retryable = found && ["FAILED", "CANCELLED"].includes(found.settlementStatus) &&
          found.settlementOption === "GATEWAY" &&
          ["FAILED", "CANCELLED"].includes(found.lastPaymentAttempt?.status);
        if (!found || found.settlementIntent !== "PAY_NOW" ||
            (!retryable && found.settlementStatus !== "AWAITING_PAYMENT_CHOICE")) {
          setMessage("This request is not available for the card checkout demo.");
          return;
        }
        setRequest(found);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load this extra-hours request."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [requestId]);

  const completeDemo = async (event) => {
    event.preventDefault();
    if (!request || submitting) return;
    setSubmitting(true);
    setMessage("");
    const previousAttemptReference = ["FAILED", "CANCELLED"].includes(request.settlementStatus)
      ? request.lastPaymentAttempt?.transactionReference
      : null;
    setCardName("");
    setCardNumber("");
    setExpiry("");
    setCvv("");
    try {
      const response = await simulateSandboxGatewayAttempt(request.requestId, outcome, previousAttemptReference);
      const payment = response.data.payment;
      const nextRequest = {
        ...request,
        settlementStatus: payment.status,
        settlementOption: "GATEWAY",
        lastPaymentAttempt: {
          method: "GATEWAY",
          status: payment.outcome,
          transactionReference: payment.transactionReference,
          attemptedAt: new Date().toISOString(),
        },
      };
      setRequest(nextRequest);
      setResult({ outcome: payment.outcome, message: response.data.message });
      setDemoComplete(true);
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to simulate the gateway payment."));
    } finally {
      setSubmitting(false);
    }
  };

  const startRetry = () => {
    setCardName("");
    setCardNumber("");
    setExpiry("");
    setCvv("");
    setOutcome("SUCCESS");
    setResult(null);
    setDemoComplete(false);
  };

  const term = request?.academicTerm
    ? `${seasonLabel(request.academicTerm.season)} ${request.academicTerm.academicYear}`
    : "Academic term unavailable";

  return (
    <AppPageShell
      eyebrow="SANDBOX CHECKOUT DEMO"
      title="Credit/Debit checkout."
      description="Local sandbox simulation only. Card details stay in this tab and are never sent or stored. Choose an outcome to test success, failure, cancellation, and retry."
      backTo="/my/extra-hours-requests"
      backLabel="Extra-hours requests"
    >
      {loading ? <p className="admin-hint loading-indicator">Loading request...</p> : null}
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {request ? (
        <div className="extra-hours-card-demo-layout">
          <section className="admin-panel extra-hours-card-demo-summary">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Extra-hours request</h2>
                <p className="section-meta">{term}</p>
              </div>
              <span className={`status-badge workflow-${request.settlementStatus.toLowerCase()}`}>
                {request.settlementStatus === "AWAITING_PAYMENT_CHOICE"
                  ? "Awaiting payment choice"
                  : `Gateway payment ${request.settlementStatus.toLowerCase()}`}
              </span>
            </div>
            {request.requestedItems.map((item, index) => (
              <div className="extra-hours-card-demo-item" key={`${request.requestId}-${item.courseId || index}`}>
                <div>
                  <strong>{item.code}</strong>
                  {item.name ? <span className="extra-hours-pay-course-name">{item.name}</span> : null}
                </div>
                <span>{item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
                <strong>{formatCurrency(item.subtotal)}</strong>
              </div>
            ))}
            <div className="extra-hours-pay-total">
              <span>{request.totalRequestedHours} requested hours</span>
              <strong>{formatCurrency(request.totalCost)}</strong>
            </div>
          </section>

          <section className="admin-panel extra-hours-card-demo-checkout">
            <div className="extra-hours-card-demo-brand">
              <svg aria-hidden="true" viewBox="0 0 32 32" className="extra-hours-payment-icon">
                <rect x="3" y="6" width="26" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M3 12h26M8 20h6" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
              <div><strong>Secure checkout</strong><span>Credit / Debit</span></div>
            </div>
            {demoComplete ? (
              <div className="extra-hours-card-demo-complete" role="status">
                <span className={`extra-hours-card-demo-result-icon ${result?.outcome === "SUCCESS" ? "is-success" : "is-failure"}`} aria-hidden="true">{result?.outcome === "SUCCESS" ? "✓" : result?.outcome === "FAILED" ? "×" : "↺"}</span>
                <h2>{result?.outcome === "SUCCESS" ? "Sandbox payment succeeded" : result?.outcome === "FAILED" ? "Sandbox payment failed" : "Sandbox payment cancelled"}</h2>
                <p>{result?.message} The card fields were cleared before the simulator request.</p>
                {result?.outcome === "SUCCESS" ? (
                  <Link className="primary-button" to="/my/extra-hours-requests">Return to requests</Link>
                ) : (
                  <button className="primary-button" type="button" onClick={startRetry}>Retry payment</button>
                )}
              </div>
            ) : (
              <form className="extra-hours-card-demo-form" onSubmit={completeDemo} autoComplete="off">
                <p className="extra-hours-card-demo-notice" id="extra-hours-card-demo-notice">
                  Local test form only. These fields are cleared before the request; only the selected simulated outcome and retry reference are sent.
                </p>
                <label>
                  Simulated gateway result
                  <select value={outcome} onChange={(event) => setOutcome(event.target.value)}>
                    <option value="SUCCESS">Payment succeeds</option>
                    <option value="FAILED">Payment fails</option>
                    <option value="CANCELLED">Payment is cancelled</option>
                  </select>
                </label>
                <label>
                  Name on card
                  <input type="text" value={cardName} onChange={(event) => setCardName(event.target.value)} maxLength={100} required autoComplete="off" />
                </label>
                <label>
                  Card number
                  <input type="text" inputMode="numeric" value={cardNumber} onChange={(event) => setCardNumber(event.target.value)} placeholder="0000 0000 0000 0000" minLength={12} maxLength={23} pattern="[0-9 ]{12,23}" required autoComplete="off" />
                </label>
                <div className="extra-hours-card-demo-row">
                  <label>
                    Expiration date
                    <input type="text" value={expiry} onChange={(event) => setExpiry(event.target.value)} placeholder="MM/YY" pattern="(0[1-9]|1[0-2])/[0-9]{2}" maxLength={5} required autoComplete="off" />
                  </label>
                  <label>
                    CVV
                    <input type="password" inputMode="numeric" value={cvv} onChange={(event) => setCvv(event.target.value)} minLength={3} maxLength={4} pattern="[0-9]{3,4}" required autoComplete="new-password" />
                  </label>
                </div>
                <button className="primary-button extra-hours-card-demo-submit" type="submit" disabled={submitting}>
                  {submitting ? "Simulating..." : `Simulate payment · ${formatCurrency(request.totalCost)}`}
                </button>
              </form>
            )}
          </section>
        </div>
      ) : null}
    </AppPageShell>
  );
}
