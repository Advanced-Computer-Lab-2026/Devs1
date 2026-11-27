import { SummarySkeleton } from "../components/StudentDataSkeleton";
import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getMyPaymentHistory } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { useAuth } from "../context/useAuth";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import { formatDateTime, termLabel } from "./advisingFormat";
import "./advising.css";
import "./coordinator.css";
import "./paymentHistory.css";

const LABELS = {
  WALLET: "Wallet", GATEWAY: "Gateway", DEFERRED: "Deferred",
  PENDING: "Pending", PAID: "Paid", FAILED: "Failed", CANCELLED: "Cancelled",
  REFUNDED: "Refunded", REVERSED: "Reversed", OUTSTANDING: "Outstanding",
  REMOVED: "Removed", SETTLED: "Settled", CHARGE: "Payment", REFUND: "Refund", REVERSAL: "Reversal",
};
const TAG_STYLES = {
  CHARGE: "workflow-draft",
  REFUND: "workflow-processed",
  WALLET: "workflow-draft",
  GATEWAY: "workflow-ready_to_process",
  DEFERRED: "workflow-awaiting_payment_choice",
  PAID: "workflow-processed",
  SETTLED: "workflow-processed",
  REFUNDED: "workflow-processed",
  PENDING: "workflow-awaiting_payment_choice",
  OUTSTANDING: "workflow-awaiting_payment_choice",
  FAILED: "payment-history-tag-failed",
};

function PaymentTag({ value }) {
  return (
    <span className={`status-badge ${TAG_STYLES[value] || "workflow-not_started"}`}>
      {LABELS[value] || value || "Unavailable"}
    </span>
  );
}

const currency = (amount) => amount == null ? "Unavailable" : `EGP ${Number(amount).toLocaleString("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})}`;

export default function PaymentHistoryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [history, setHistory] = useState(null);
  const [activeTab, setActiveTab] = useState("payments");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(true);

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
  const recordCount = history ? history.payments.length + history.deferredCharges.length : 0;

  return (
    <div className="payment-history-page">
    <AdvisingDirectoryLayout
      title="Payments & Deferred Charges"
      preferHistory={user?.role === "STUDENT" && user?.studentType === "ADVISING"}
      busy={loading}
      headerStudentCount={history && `${recordCount} record${recordCount === 1 ? "" : "s"}`}
      headerLeading={(history || loading) && (
        <button type="button" className="coordinator-directory-summary-toggle"
          disabled={loading} aria-expanded={summaryOpen} aria-controls="payment-history-summary"
          onClick={() => setSummaryOpen((open) => !open)}>
          Summary
          <svg className="coordinator-summary-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 5 14 14M9 19h10V9" />
          </svg>
        </button>
      )}
      headerSummary={(history || loading) && (
        <div className="coordinator-directory-summary-cards" id="payment-history-summary"
          aria-hidden={!summaryOpen} inert={!summaryOpen}>
          <div className="coordinator-directory-summary-clip">
            <div className="coordinator-directory-summary-content">
              {!history ? <SummarySkeleton labels={["Extra-hours payments", "Deferred charges", "Outstanding deferred charges"]} subtext={false} /> : <section className="stat-row" aria-label="Payment history summary">
                <div className="stat-tile">
                  <p className="detail-label">Extra-hours payments</p>
                  <p className="detail-value">{history.payments.length}</p>
                </div>
                <div className="stat-tile">
                  <p className="detail-label">Deferred charges</p>
                  <p className="detail-value">{history.deferredCharges.length}</p>
                </div>
                <div className="stat-tile">
                  <p className="detail-label">Outstanding deferred charges</p>
                  <p className="detail-value">{history.deferredCharges.filter(({ status }) => status === "OUTSTANDING").length}</p>
                </div>
              </section>}
            </div>
          </div>
        </div>
      )}
      headerAction={(
        <div className="pending-work-header-actions">
          <Link className="page-back-button" to="/my/wallet">My wallet</Link>
          <Link className="page-back-button" to="/my/extra-hours-requests/history">Request history</Link>
        </div>
      )}
    >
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

        {message ? <div className="payment-history-error" role="alert">
          <p>{message}</p>
          <button className="secondary-button action-text-button" type="button" onClick={() => {
            setMessage(""); setLoading(true); setAttempt((current) => current + 1);
          }}>Try again</button>
        </div> : null}
        <div id="history-panel" role="tabpanel" aria-labelledby={`tab-${activeTab}`} tabIndex={0}>
          {loading && !history ? <div className="panel-header"><h2 className="panel-title">{title}</h2><span className="section-meta">Newest first</span></div> : null}
          {loading ? <ContentSkeleton variant="table" tableClassName="group-table" tableWrapClassName="payment-history-table-scroll" columns={["Date", "Academic term", "Reference", ...(paymentsActive ? ["Type"] : []), "Amount", "Settlement option", "Status"]} refreshing={Boolean(history)} label="Loading payments and deferred charges..." /> : null}
          {!message && history ? <>
            <div className="panel-header"><h2 className="panel-title">{title}</h2>
              <span className="section-meta">Newest first</span></div>
            {rows.length === 0 ? <p className="admin-hint">
              {paymentsActive ? "No extra-hours payment records have been recorded yet." : "No deferred charges have been recorded yet."}
            </p> : <div className="payment-history-table-scroll" role="region" aria-label={title} tabIndex={0}>
              <table className="group-table">
                <caption className="visually-hidden">{title} — all academic terms</caption>
                <thead><tr>
                  <th scope="col">Date</th><th scope="col">Academic term</th>
                  <th scope="col" className="payment-history-reference">Reference</th>
                  {paymentsActive ? <th scope="col">Type</th> : null}
                  <th scope="col">Amount</th><th scope="col">Settlement option</th><th scope="col">Status</th>
                </tr></thead>
                <tbody>{rows.map((record) => {
                  const requestId = record.relatedRequest?.id;
                  const receiptPath = requestId
                    ? `/my/extra-hours-requests/${encodeURIComponent(requestId)}/receipt`
                    : null;
                  return <tr key={record.id}
                    className={receiptPath ? "payment-history-clickable-row" : undefined}
                    onClick={receiptPath ? () => navigate(receiptPath) : undefined}>
                  <td>{record.date ? receiptPath
                    ? <Link to={receiptPath} aria-label="Open receipt or confirmation"
                      onClick={(event) => event.stopPropagation()}>{formatDateTime(record.date)}</Link>
                    : formatDateTime(record.date)
                    : "Unavailable"}</td>
                  <td>{termLabel(record.relatedRequest?.academicTerm) || "Unavailable"}</td>
                  <td className="payment-history-reference">{record.reference ||
                    (record.status === "OUTSTANDING" && record.settlementOption === "DEFERRED"
                      ? "Pending installment creation"
                      : "—")}</td>
                  {paymentsActive ? <td><PaymentTag value={record.recordType} /></td> : null}
                  <td className="payment-history-amount">{currency(record.amount)}</td>
                  <td><PaymentTag value={record.settlementOption} /></td>
                  <td><PaymentTag value={record.status} /></td>
                </tr>;
                })}</tbody>
              </table>
            </div>}
          </> : null}
        </div>
      </section>
    </AdvisingDirectoryLayout>
    </div>
  );
}
