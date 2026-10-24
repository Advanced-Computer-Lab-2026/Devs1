import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyWallet } from "../api/advisingApi";
import AppPageShell from "./AppPageShell";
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
  const [wallet, setWallet] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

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
  }, [attempt]);

  const student = wallet?.student;
  const totals = wallet?.totals;
  const transactions = wallet?.transactions || [];

  return (
    <div className="wallet-page">
    <AppPageShell
      eyebrow={student ? `STUDENT WALLET · ${student.studentId}` : "STUDENT WALLET"}
      title="My wallet"
      description="Review your current wallet balance, refund credits, and extra-hours payment debits."
      backTo="/home"
      backLabel="Home"
      actions={<Link className="secondary-button" to="/my/payment-history">Payment history</Link>}
    >
      {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p>
        <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
      </div> : null}
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading wallet...</p> : null}

      {wallet ? (
        <>
          <section className="admin-panel">
            <div className="detail-header summary-grid">
              <div>
                <p className="detail-label">Current balance</p>
                <p className="detail-value">{formatCurrency(wallet.walletBalance)}</p>
                <p className="detail-sub">Available for extra-hours payments</p>
              </div>
              <div>
                <p className="detail-label">Total refund credits</p>
                <p className="detail-value">+ {formatCurrency(totals.totalCredits)}</p>
                <p className="detail-sub">Credited from refunded requests</p>
              </div>
              <div>
                <p className="detail-label">Total payment debits</p>
                <p className="detail-value">− {formatCurrency(totals.totalDebits)}</p>
                <p className="detail-sub">Debited for approved extra hours</p>
              </div>
              <div>
                <p className="detail-label">Student</p>
                <p className="detail-value">{student.fullName}</p>
                <p className="detail-sub">
                  {student.studentId} · {student.major} · Semester {student.currentSemester}
                </p>
              </div>
            </div>
          </section>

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
              <div className="coordinator-table-scroll"><table className="group-table advising-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Related request / payment</th>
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
                          <details className="request-row-details"><summary>Details</summary>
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
                          {!tx.reference && !req ? <span className="cell-secondary">No related reference</span> : null}
                          </details>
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
              </table></div>
            )}
          </section>
        </>
      ) : null}
    </AppPageShell>
    </div>
  );
}
