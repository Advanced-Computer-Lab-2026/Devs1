import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getMyPaymentHistory } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import { formatDateTime, termLabel } from "./advisingFormat";
import "./paymentHistory.css";

const LABELS = {
  WALLET: "Wallet", GATEWAY: "Gateway", DEFERRED: "Deferred",
  PENDING: "Pending", PAID: "Paid", FAILED: "Failed", CANCELLED: "Cancelled",
  REFUNDED: "Refunded", REVERSED: "Reversed", OUTSTANDING: "Outstanding",
  REMOVED: "Removed", SETTLED: "Settled", CHARGE: "Payment", REFUND: "Refund", REVERSAL: "Reversal",
};
const currency = (amount) => amount == null ? "Unavailable" : `EGP ${Number(amount).toLocaleString("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})}`;

export default function PaymentHistoryPage() {
  const [history, setHistory] = useState(null);
  const [activeTab, setActiveTab] = useState("payments");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMyPaymentHistory()
      .then((response) => { if (!cancelled) setHistory(response.data); })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load your payment history."));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  const paymentsActive = activeTab === "payments";
  const rows = history?.[activeTab] || [];
  const title = paymentsActive ? "Extra-hours payments" : "Deferred charges";

  return (
    <div className="payment-history-page">
    <AppPageShell eyebrow="ADVISING STUDENT" title="Payments & Deferred Charges"
      description="Review your extra-hours payment records and deferred charges, with their recorded settlement options and current statuses."
      backTo="/home" backLabel="Home" wide
      actions={<>
        <Link className="secondary-button" to="/my/wallet">My wallet</Link>
        <Link className="secondary-button" to="/my/extra-hours-requests">Request history</Link>
      </>}>
      <section className="admin-panel payment-history-panel" aria-busy={loading}>
        <div className="payment-history-tabs" role="tablist" aria-label="History type" onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "payments" : event.key === "End" ? "deferredCharges"
            : paymentsActive ? "deferredCharges" : "payments";
          setActiveTab(next);
          document.getElementById(`tab-${next}`)?.focus();
        }}>
          {[["payments", "Extra-hours payments"], ["deferredCharges", "Deferred charges"]].map(([key, label]) => (
            <button key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={activeTab === key}
              tabIndex={activeTab === key ? 0 : -1}
              aria-controls="history-panel" className="secondary-button" onClick={() => setActiveTab(key)}>
              {label}{history ? ` (${history[key].length})` : ""}
            </button>
          ))}
        </div>
        {loading ? <p className="admin-hint loading-indicator" role="status">Loading history...</p> : null}
        {message ? <div className="payment-history-error" role="alert">
          <p>{message}</p>
          <button className="secondary-button" type="button" onClick={() => {
            setMessage(""); setLoading(true); setAttempt((current) => current + 1);
          }}>Try again</button>
        </div> : null}
        <div id="history-panel" role="tabpanel" aria-labelledby={`tab-${activeTab}`} tabIndex={0}>
          {!loading && !message && history ? <>
            <div className="panel-header"><h2 className="panel-title">{title}</h2>
              <span className="section-meta">Newest first</span></div>
            {rows.length === 0 ? <p className="admin-hint">
              {paymentsActive ? "No extra-hours payment records have been recorded yet." : "No deferred charges have been recorded yet."}
            </p> : <div className="payment-history-table-scroll">
              <table className="group-table advising-table">
                <caption className="payment-history-caption">{title} — all academic terms</caption>
                <thead><tr>
                  <th scope="col">Date</th><th scope="col">Academic term</th>
                  <th scope="col">Related request</th><th scope="col">Reference</th>
                  {paymentsActive ? <th scope="col">Type</th> : null}
                  <th scope="col">Amount</th><th scope="col">Settlement option</th><th scope="col">Status</th>
                </tr></thead>
                <tbody>{rows.map((record) => <tr key={record.id}>
                  <td>{record.date ? formatDateTime(record.date) : "Unavailable"}</td>
                  <td>{termLabel(record.relatedRequest?.academicTerm) || "Unavailable"}</td>
                  <td className="payment-history-reference">{record.relatedRequest?.id || "Unavailable"}</td>
                  <td className="payment-history-reference">{record.reference ||
                    (record.status === "OUTSTANDING" && record.settlementOption === "DEFERRED"
                      ? "Pending installment creation"
                      : "—")}</td>
                  {paymentsActive ? <td>{LABELS[record.recordType] || record.recordType}</td> : null}
                  <td className="payment-history-amount">{currency(record.amount)}</td>
                  <td>{LABELS[record.settlementOption] || record.settlementOption}</td>
                  <td><span className="payment-history-status" data-status={record.status}>
                    {LABELS[record.status] || record.status}
                  </span></td>
                </tr>)}</tbody>
              </table>
            </div>}
          </> : null}
        </div>
      </section>
    </AppPageShell>
    </div>
  );
}
