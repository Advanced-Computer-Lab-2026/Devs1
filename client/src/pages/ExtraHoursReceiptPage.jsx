import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { downloadMyExtraHoursReceipt, getMyExtraHoursReceipt, readBlobErrorMessage } from "../api/advisingApi";
import { operationToast } from "../utils/operationToast";
import AppPageShell from "./AppPageShell";
import "./extraHoursReceipt.css";

const currency = (amount) => `EGP ${Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = (value) => value ? new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Cairo",
}).format(new Date(value)) : "Unavailable";
const termLabel = (term) => term ? `${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}` : "Unavailable";

export default function ExtraHoursReceiptPage() {
  const { requestId } = useParams();
  const [receipt, setReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const downloadRef = useRef(false);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMyExtraHoursReceipt(requestId)
      .then((response) => {
        if (!cancelled) {
          setReceipt(response.data.receipt);
          setMessage("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setReceipt(null);
          setMessage(error.response?.data?.message || "Unable to load this receipt or confirmation.");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [requestId, attempt]);

  const download = async () => {
    if (downloadRef.current || !receipt) return;
    downloadRef.current = true;
    setDownloading(true);
    setMessage("");
    operationToast.loading({ key: `settlement-pdf-${requestId}`, title: "Preparing settlement PDF", description: "Downloading your document." });
    try {
      const response = await downloadMyExtraHoursReceipt(requestId);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      const prefix = receipt.documentType === "PAYMENT_RECEIPT" ? "payment-receipt" : "deferred-payment-confirmation";
      link.href = url;
      link.download = `${prefix}-${requestId}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      operationToast.success({ key: `settlement-pdf-${requestId}`, title: "Settlement PDF downloaded", description: "The document is ready in your downloads." });
    } catch (error) {
      operationToast.error({
        key: `settlement-pdf-${requestId}`,
        title: "Document download failed",
        description: await readBlobErrorMessage(error, "Unable to download this document."),
        button: { title: "Retry", onClick: () => { void download(); } },
      });
    } finally {
      downloadRef.current = false;
      setDownloading(false);
    }
  };

  const isPaymentReceipt = receipt?.documentType === "PAYMENT_RECEIPT";
  const isDeferredConfirmation = receipt?.documentType === "DEFERRED_PAYMENT_CONFIRMATION";

  return (
    <AppPageShell
      eyebrow="ADVISING STUDENT"
      title={receipt?.title || "Extra-hours settlement document."}
      description={isPaymentReceipt
        ? "View the confirmed payment details for your extra-hours request."
        : "View the confirmation for an amount deferred to your next installment."}
      backTo="/my/extra-hours-requests/history"
      backLabel="Request history"
      wide
      actions={receipt ? <>
        <button className="secondary-button" type="button" disabled={downloading} onClick={download}>
          {downloading ? "Preparing PDF..." : "Download PDF"}
        </button>
        {isDeferredConfirmation ? <button
          className="secondary-button"
          type="button"
          onClick={() => window.print()}
          aria-label="Print deferred-payment confirmation"
        >Print</button> : null}
      </> : null}
    >
      {loading ? <ContentSkeleton variant="receipt" fields={6} refreshing={Boolean(receipt)} label="Loading document..." /> : null}
      {message ? <div className="extra-hours-receipt-message" role="alert">
        <p>{message}</p>
        {!receipt ? <button className="secondary-button" type="button" onClick={() => {
          setLoading(true);
          setAttempt((current) => current + 1);
        }}>Try again</button> : null}
      </div> : null}
      {receipt ? <section className="admin-panel extra-hours-receipt-card" aria-labelledby="extra-hours-receipt-heading">
        <div className="extra-hours-receipt-heading">
          <div>
            <p className="kicker">{isPaymentReceipt ? "PAYMENT RECORD" : "INSTALLMENT CONFIRMATION"}</p>
            <h2 id="extra-hours-receipt-heading">{receipt.title}</h2>
          </div>
          <span className="status-badge">{isPaymentReceipt ? "Paid" : "Deferred to Next Installment"}</span>
        </div>

        {!isPaymentReceipt ? <p className="extra-hours-receipt-notice">
          This confirms that an amount was added to the related installment. It is not a paid receipt.
        </p> : null}
        {receipt.settlementStatus === "REFUNDED" ? <p className="extra-hours-receipt-notice">
          This document records the original payment. The current request status is Refunded.
        </p> : null}

        <dl className="extra-hours-receipt-fields">
          <div><dt>Student</dt><dd>{receipt.student?.fullName || "Unavailable"}</dd></div>
          <div><dt>Student ID</dt><dd>{receipt.student?.studentId || "Unavailable"}</dd></div>
          <div><dt>Extra-hours request</dt><dd className="extra-hours-receipt-reference">{receipt.requestId}</dd></div>
          <div><dt>Academic term</dt><dd>{termLabel(receipt.academicTerm)}</dd></div>
          <div><dt>{isPaymentReceipt ? "Amount paid" : "Amount due"}</dt><dd>{currency(receipt.amount)}</dd></div>
          {isPaymentReceipt ? <>
            <div><dt>Payment method</dt><dd>{receipt.paymentMethod === "WALLET" ? "Wallet" : "Payment gateway"}</dd></div>
            <div><dt>Transaction reference</dt><dd className="extra-hours-receipt-reference">{receipt.transactionReference || "Unavailable"}</dd></div>
            <div><dt>Payment date</dt><dd>{dateTime(receipt.paidAt)}</dd></div>
          </> : <>
            <div><dt>Related installment</dt><dd>{receipt.installment?.reference || "Pending installment creation"}</dd></div>
            <div><dt>Installment due date</dt><dd>{receipt.installment?.dueDate
              ? dateTime(receipt.installment.dueDate)
              : "Assigned when the installment is created"}</dd></div>
            <div><dt>Confirmation date</dt><dd>{dateTime(receipt.confirmedAt)}</dd></div>
            <div><dt>Deferred charge status</dt><dd>{receipt.deferredChargeStatus || "Unavailable"}</dd></div>
          </>}
        </dl>
        <div className="extra-hours-receipt-footer">
          <Link className="secondary-button" to="/my/payment-history">Payment history</Link>
          <Link className="secondary-button" to="/my/extra-hours-requests/history">Extra-hours request history</Link>
        </div>
      </section> : null}
    </AppPageShell>
  );
}
