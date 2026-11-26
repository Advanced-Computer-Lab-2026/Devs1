import { coursePricePerHour } from "./advisingFormat";

const formatCurrency = (amount) =>
  `EGP ${Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function WalletIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="extra-hours-payment-icon">
      <rect x="4" y="8" width="24" height="18" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M4 12h24M21 18h7" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="21" cy="18" r="1.2" fill="currentColor" />
    </svg>
  );
}

function CardIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="extra-hours-payment-icon">
      <rect x="3" y="6" width="26" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M3 12h26M8 20h6" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export default function ExtraHoursPaymentWindow({
  request,
  onClose,
  onPayWithWallet,
  onPayWithCard,
  busy,
  insufficientBalance,
  onCloseInsufficientBalance,
}) {
  if (!request) return null;
  const term = request.academicTerm
    ? `${request.academicTerm.season} ${request.academicTerm.academicYear}`
    : "Academic term unavailable";

  return (
    <div className="extra-hours-pay-window-backdrop" onMouseDown={onClose}>
      <section
        className="admin-panel extra-hours-pay-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby="extra-hours-pay-window-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="panel-header">
          <div>
            <h2 className="panel-title" id="extra-hours-pay-window-title">Pay now</h2>
            <p className="section-meta">Extra-hours request · {term}</p>
          </div>
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Close</button>
        </div>

        <section className="extra-hours-pay-request-summary" aria-label="Request details">
          <h3>Request details</h3>
          <div className="extra-hours-pay-course-list">
            {(request.requestedItems || []).map((item, index) => (
              <article className="extra-hours-pay-course" key={`${request.requestId}-${item.courseId || index}`}>
                <div>
                  <strong>{item.code || "Course"}</strong>
                  {item.name ? <span className="extra-hours-pay-course-name">{item.name}</span> : null}
                </div>
                <div className="extra-hours-pay-course-costs">
                  <span>{item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
                  <span>Price Per Hour: {coursePricePerHour(item) === null ? "Unavailable" : formatCurrency(coursePricePerHour(item))}</span>
                  <strong>{formatCurrency(item.subtotal)}</strong>
                </div>
              </article>
            ))}
          </div>
          <div className="extra-hours-pay-total">
            <span>{request.totalRequestedHours} requested hours</span>
            <strong>{formatCurrency(request.totalCost)}</strong>
          </div>
        </section>

        <section className="extra-hours-payment-choice" aria-labelledby="extra-hours-payment-choice-title">
          <h3 id="extra-hours-payment-choice-title">Choose your payment method:</h3>
          <div className="extra-hours-payment-method-grid">
            <button className="extra-hours-payment-method-card action-text-button" type="button" onClick={onPayWithWallet} disabled={busy}>
              <WalletIcon />
              <span><strong>{busy ? "Paying..." : "Wallet"}</strong><small>Pay from your wallet balance</small></span>
            </button>
            <button className="extra-hours-payment-method-card" type="button" onClick={onPayWithCard} disabled={busy}>
              <CardIcon />
              <span><strong>Stripe test checkout</strong><small>Enter test card details on Stripe. No real payment is processed.</small></span>
            </button>
          </div>
        </section>

        {insufficientBalance ? (
          <div className="extra-hours-payment-result-backdrop">
            <section className="extra-hours-payment-result" role="alertdialog" aria-modal="true" aria-labelledby="extra-hours-payment-failed-title">
              <svg aria-hidden="true" viewBox="0 0 48 48" className="extra-hours-payment-failed-icon">
                <circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" strokeWidth="4" />
                <path d="m17 17 14 14m0-14L17 31" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
              </svg>
              <h3 id="extra-hours-payment-failed-title">Payment failed due to insufficient balance</h3>
              <button className="primary-button" type="button" onClick={onCloseInsufficientBalance}>Close</button>
            </section>
          </div>
        ) : null}
      </section>
    </div>
  );
}
