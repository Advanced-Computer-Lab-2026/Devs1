import ContentSkeleton from "../components/ContentSkeleton";
import { SummarySkeleton } from "../components/StudentDataSkeleton";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyWallet } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import "./advising.css";
import "./coordinator.css";
import "./wallet.css";
import { formatDateTime, seasonLabel } from "./advisingFormat";

const formatCurrency = (amount) =>
  `EGP ${Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const TYPE_META = {
  REFUND_CREDIT: {
    label: "Refund credit",
    badgeClass: "workflow-processed",
    sign: "+",
  },
  PAYMENT_DEBIT: {
    label: "Payment debit",
    badgeClass: "workflow-awaiting_payment_choice",
    sign: "−",
  },
};

// Requirement 89: Advising Student views their wallet balance and wallet
// transaction history (refund credits and payment debits with amount, date,
// related request or payment, and resulting balance).
export default function WalletPage() {
  const { user } = useAuth();
  const [wallet, setWallet] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [summaryOpen, setSummaryOpen] = useState(true);

  useEffect(() => {
    let cancelled = false;

    getMyWallet()
      .then((response) => {
        if (!cancelled) setWallet(response.data);
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(getApiErrorMessage(error, "Unable to load your wallet."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const student = wallet?.student;
  const totals = wallet?.totals;
  const transactions = wallet?.transactions || [];

  const summary = wallet ? (
    <section className="stat-row" aria-label="Wallet summary">
      <div className="stat-tile">
        <p className="detail-label">Current balance</p>
        <p className="detail-value">{formatCurrency(wallet.walletBalance)}</p>
        <p className="detail-sub">Available for extra-hours payments</p>
      </div>
      <div className="stat-tile">
        <p className="detail-label">Total refund credits</p>
        <p className="detail-value">+ {formatCurrency(totals.totalCredits)}</p>
        <p className="detail-sub">Credited from refunded requests</p>
      </div>
      <div className="stat-tile">
        <p className="detail-label">Total payment debits</p>
        <p className="detail-value">− {formatCurrency(totals.totalDebits)}</p>
        <p className="detail-sub">Debited for approved extra hours</p>
      </div>
      <div className="stat-tile">
        <p className="detail-label">Student</p>
        <p className="detail-value">{student.fullName}</p>
        <p className="detail-sub">
          {student.studentId} · {student.major} · Semester {student.currentSemester}
        </p>
      </div>
    </section>
  ) : loading ? <SummarySkeleton labels={["Current balance", "Total refund credits", "Total payment debits", "Student"]} descriptions={["Available for extra-hours payments", "Credited from refunded requests", "Debited for approved extra hours", "Student ID · Major · Semester"]} /> : null;

  return (
    <div className="wallet-page">
      <AdvisingDirectoryLayout
        title="My Wallet"
        preferHistory={user?.role === "STUDENT" && user?.studentType === "ADVISING"}
        busy={loading}
        headerStudentCount={student && `${student.fullName} · ${student.studentId}`}
        headerLeading={(wallet || loading) && (
          <button type="button" className="coordinator-directory-summary-toggle"
            disabled={loading} aria-expanded={summaryOpen} aria-controls="wallet-summary"
            onClick={() => setSummaryOpen((open) => !open)}>
            Summary
            <svg className="coordinator-summary-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m5 5 14 14M9 19h10V9" />
            </svg>
          </button>
        )}
        headerSummary={(wallet || loading) && (
          <div className="coordinator-directory-summary-cards" id="wallet-summary" aria-hidden={!summaryOpen} inert={!summaryOpen}>
            <div className="coordinator-directory-summary-clip">
              <div className="coordinator-directory-summary-content">{summary}</div>
            </div>
          </div>
        )}
        headerAction={(
          <div className="pending-work-header-actions">
            <Link className="page-back-button" to="/my/payment-history">View payment history</Link>
          </div>
        )}
      >
        <div className="wallet-content">
          {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
          {loading ? <ContentSkeleton variant="wallet" refreshing={Boolean(wallet)} label="Loading wallet...">
            <section className="admin-panel"><div className="panel-header"><h2 className="panel-title">Wallet transaction history</h2><span className="section-meta"><span className="skeleton-block skeleton-text">0 transactions</span></span></div>
              <ContentSkeleton variant="table" tableClassName="group-table advising-table" tableWrapClassName="wallet-table-scroll" columns={["Date", "Type", "Related request / payment", "Amount", "Resulting balance"]} label="Loading wallet transactions..." />
            </section>
          </ContentSkeleton> : null}

          {wallet ? (
            <section className="admin-panel">
              <div className="panel-header">
                <h2 className="panel-title">Wallet transaction history</h2>
                <span className="section-meta">
                  {totals.transactionCount} transaction{totals.transactionCount === 1 ? "" : "s"}
                </span>
              </div>

              {transactions.length === 0 ? (
                <p className="admin-hint">No wallet transactions have been recorded for your account yet.</p>
              ) : (
                <div className="wallet-table-scroll" role="region" aria-label="Wallet transactions" tabIndex={0}>
                  <table className="group-table advising-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th className="wallet-transaction-type">Type</th>
                        <th className="wallet-transaction-details">Related request / payment</th>
                        <th>Amount</th>
                        <th>Resulting balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transactions.map((tx) => {
                        const meta = TYPE_META[tx.type] || {
                          label: tx.type,
                          badgeClass: "workflow-not_started",
                          sign: "",
                        };
                        const req = tx.relatedRequest;

                        return (
                          <tr key={tx.id}>
                            <td className="cell-nowrap">{formatDateTime(tx.transactionDate)}</td>
                            <td>
                              <span className={`status-badge ${meta.badgeClass}`}>{meta.label}</span>
                            </td>
                            <td>
                              <span className="cell-primary">
                                {tx.description ||
                                  (req
                                    ? `Extra-hours request (${req.totalRequestedHours} hrs)`
                                    : "Wallet transaction")}
                              </span>
                              {tx.reference ? (
                                <span className="cell-secondary mono">Ref: {tx.reference}</span>
                              ) : null}
                              {req ? (
                                <span className="cell-secondary">
                                  {req.term
                                    ? `${seasonLabel(req.term.season)} ${req.term.academicYear} · `
                                    : ""}
                                  {req.courses.map((c) => `${c.code} (${c.requestedHours}h)`).join(", ")}
                                </span>
                              ) : null}
                            </td>
                            <td className="cell-nowrap">
                              <strong>
                                {meta.sign} {formatCurrency(tx.amount)}
                              </strong>
                            </td>
                            <td className="cell-nowrap">
                              <strong>{formatCurrency(tx.balanceAfterTransaction)}</strong>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </div>
      </AdvisingDirectoryLayout>
    </div>
  );
}
