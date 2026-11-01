import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getMyExtraHoursRequestsAwaitingChoice } from "../api/advisingApi";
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

  useEffect(() => {
    let cancelled = false;
    getMyExtraHoursRequestsAwaitingChoice()
      .then((response) => {
        if (cancelled) return;
        const found = (response.data.requests || []).find((item) => item.requestId === requestId);
        if (!found || found.settlementIntent !== "PAY_NOW") {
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

  const completeDemo = (event) => {
    event.preventDefault();
    setCardName("");
    setCardNumber("");
    setExpiry("");
    setCvv("");
    setDemoComplete(true);
  };

  const term = request?.academicTerm
    ? `${seasonLabel(request.academicTerm.season)} ${request.academicTerm.academicYear}`
    : "Academic term unavailable";

  return (
    <AppPageShell
      eyebrow="SANDBOX CHECKOUT DEMO"
      title="Credit/Debit checkout."
      description="This is a visual test only. No payment is sent to a gateway, and this demo does not mark the request as paid."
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
              <span className="status-badge workflow-awaiting_payment_choice">Awaiting payment choice</span>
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
                <span aria-hidden="true">✓</span>
                <h2>Demo payment complete</h2>
                <p>No payment was processed, the request remains unpaid, and the card fields were cleared without being sent or saved.</p>
                <Link className="primary-button" to="/my/extra-hours-requests">Return to requests</Link>
              </div>
            ) : (
              <form className="extra-hours-card-demo-form" onSubmit={completeDemo} autoComplete="off">
                <p className="extra-hours-card-demo-notice" id="extra-hours-card-demo-notice">
                  Test form only. Entered values stay in this tab and are never sent to the application or stored.
                </p>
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
                <button className="primary-button extra-hours-card-demo-submit" type="submit">
                  Simulate payment · {formatCurrency(request.totalCost)}
                </button>
              </form>
            )}
          </section>
        </div>
      ) : null}
    </AppPageShell>
  );
}
