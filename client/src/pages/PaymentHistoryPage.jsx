import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getMyPaymentHistory } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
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
  const [filters, setFilters] = useState({ settlementOption: "", status: "", academicTerm: "" });
  const [search, setSearch] = useState("");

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
  const allRows = history?.[activeTab] || [];
  const rows = allRows.filter((record) => (!filters.settlementOption || record.settlementOption === filters.settlementOption)
    && (!filters.status || record.status === filters.status)
    && (!filters.academicTerm || termLabel(record.relatedRequest?.academicTerm) === filters.academicTerm)
    && (!search.trim() || [record.reference, record.relatedRequest?.id].some((value) => String(value || "").toLowerCase().includes(search.trim().toLowerCase()))));
  const records = [...(history?.payments || []), ...(history?.deferredCharges || [])];
  const optionsFor = (field) => [...new Set(records.map((record) => record[field]).filter(Boolean))].sort();
  const academicTerms = [...new Set(records.map((record) => termLabel(record.relatedRequest?.academicTerm)).filter(Boolean))].sort().reverse();
  const activeCount = Object.values(filters).filter(Boolean).length;
  const changeFilter = (event) => setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  const title = paymentsActive ? "Extra-hours payments" : "Deferred charges";

  return (
    <div className="payment-history-page">
    <AppPageShell eyebrow="ADVISING STUDENT" title="Payments & Deferred Charges"
      description="Review your extra-hours payment records and deferred charges, with their recorded settlement options and current statuses."
      backTo="/home" backLabel="Home" wide
      actions={<><Link className="secondary-button" to="/my/wallet">My wallet</Link><Link className="secondary-button" to="/my/extra-hours-requests">Request history</Link></>}>
      <div className="directory-toolbar">
        <div className="directory-search"><label htmlFor="payment-history-search">Search records
          <input id="payment-history-search" type="search" placeholder="Payment reference or request ID" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label></div>
        <FilterPanel activeCount={activeCount} onReset={() => setFilters({ settlementOption: "", status: "", academicTerm: "" })}>
          <div className="coordinator-filters">
            <label>Academic term<select name="academicTerm" value={filters.academicTerm} onChange={changeFilter}>
              <option value="">All academic terms</option>{academicTerms.map((value) => <option key={value} value={value}>{value}</option>)}
            </select></label>
            <label>Settlement option<select name="settlementOption" value={filters.settlementOption} onChange={changeFilter}>
              <option value="">All settlement options</option>{optionsFor("settlementOption").map((value) => <option key={value} value={value}>{LABELS[value] || value}</option>)}
            </select></label>
            <label>Status<select name="status" value={filters.status} onChange={changeFilter}>
              <option value="">All statuses</option>{optionsFor("status").map((value) => <option key={value} value={value}>{LABELS[value] || value}</option>)}
            </select></label>
          </div>
        </FilterPanel>
      </div>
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
              <span className="section-meta" aria-live="polite">{rows.length} records · Newest first</span></div>
            {rows.length === 0 ? <p className="admin-hint">
              {search || activeCount ? "No records match your search and filters." : paymentsActive ? "No extra-hours payment records have been recorded yet." : "No deferred charges have been recorded yet."}
            </p> : <div className="payment-history-table-scroll">
              <table className="group-table advising-table">
                <caption className="payment-history-caption">{title} — {filters.academicTerm || "all academic terms"}</caption>
                <thead><tr>
                  <th scope="col">Date & term</th><th scope="col">Payment & reference</th>
                  <th scope="col">Amount</th><th scope="col">Settlement & status</th><th scope="col">Details</th>
                </tr></thead>
                <tbody>{rows.map((record) => <tr key={record.id}>
                  <td><span className="cell-primary">{record.date ? formatDateTime(record.date) : "Unavailable"}</span>
                    <span className="cell-secondary">{termLabel(record.relatedRequest?.academicTerm) || "Term unavailable"}</span></td>
                  <td className="payment-history-reference"><span className="cell-primary">{paymentsActive ? LABELS[record.recordType] || record.recordType || "Payment" : "Deferred charge"}</span>
                    <span className="cell-secondary">{record.reference || (record.status === "OUTSTANDING" && record.settlementOption === "DEFERRED" ? "Pending installment creation" : "No reference recorded")}</span></td>
                  <td className="payment-history-amount">{currency(record.amount)}</td>
                  <td><span className="cell-primary">{LABELS[record.settlementOption] || record.settlementOption}</span>
                    <span className="payment-history-status" data-status={record.status}>
                    {LABELS[record.status] || record.status}
                  </span></td>
                  <td><details className="request-row-details payment-history-details">
                    <summary aria-label={`Details for ${record.reference || "this record"}`}>Details</summary>
                    <dl><dt>Related request ID</dt><dd>{record.relatedRequest?.id || "Unavailable"}</dd></dl>
                  </details></td>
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
