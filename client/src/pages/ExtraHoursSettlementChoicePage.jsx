import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getMyExtraHoursRequestsAwaitingChoice,
  confirmMyExtraHoursDeferredCharge,
  payMyExtraHoursRequest,
  saveMyExtraHoursSettlementChoice,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import AppPageShell from "./AppPageShell";
import ExtraHoursPaymentWindow from "./ExtraHoursPaymentWindow";
import { coursePricePerHour, formatDateTime, seasonLabel } from "./advisingFormat";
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
  const [confirmingDeferredRequestId, setConfirmingDeferredRequestId] = useState("");
  const [payNowRequest, setPayNowRequest] = useState(null);
  const [paymentFailureOpen, setPaymentFailureOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let latestLoad = 0;
    const refreshRequests = (showLoading = false) => {
      const loadId = ++latestLoad;
      if (showLoading) setLoading(true);
      getMyExtraHoursRequestsAwaitingChoice()
      .then((response) => {
        if (cancelled || loadId !== latestLoad) return;
        const refreshedRequests = response.data.requests || [];
        setRequests(refreshedRequests);
        setMessage("");
        setPayNowRequest((current) => {
          if (!current) return null;
          return refreshedRequests.find((item) => item.requestId === current.requestId &&
            item.settlementStatus === "AWAITING_PAYMENT_CHOICE") || null;
        });
      })
      .catch((error) => {
        if (!cancelled && loadId === latestLoad) {
          setMessage(getApiErrorMessage(error, "Unable to load your approved extra-hours requests."));
        }
      })
      .finally(() => {
        if (!cancelled && loadId === latestLoad) setLoading(false);
      });
    };

    const refreshOnReturn = () => {
      if (document.visibilityState === "visible") refreshRequests();
    };

    refreshRequests(true);
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, []);

  const handleChoose = async (request, settlementIntent) => {
    if (savingRequestId || processingPaymentRequestId) return;
    if (settlementIntent === "PAY_NOW" && request.settlementIntent === "PAY_NOW") {
      setPayNowRequest(request);
      setPaymentFailureOpen(false);
      return;
    }
    setSavingRequestId(request.requestId);
    setFeedback(null);
    try {
      const response = await saveMyExtraHoursSettlementChoice(request.requestId, settlementIntent);
      setRequests((current) => current.map((item) =>
        item.requestId === request.requestId ? response.data.request : item
      ));
      if (settlementIntent === "PAY_NOW") {
        setPayNowRequest(response.data.request);
        setPaymentFailureOpen(false);
      }
      operationToast.success({ title: "Settlement choice saved",
        description: `${response.data.message} This records your preference; no payment or charge has been made.`,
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
      setPayNowRequest(null);
      operationToast.success({ title: "Extra-hours payment completed", description: response.data.message });
    } catch (error) {
      if (method === "WALLET" && error.response?.status === 402) {
        setPaymentFailureOpen(true);
        return;
      }
      setFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to complete the extra-hours payment."),
      });
    } finally {
      setProcessingPaymentRequestId("");
    }
  };

  const handleConfirmDeferredCharge = async (request) => {
    if (savingRequestId || processingPaymentRequestId || confirmingDeferredRequestId) return;
    setConfirmingDeferredRequestId(request.requestId);
    setFeedback(null);
    try {
      const response = await confirmMyExtraHoursDeferredCharge(request.requestId);
      const { installment, amount } = response.data.deferredCharge;
      setRequests((current) => current.filter((item) => item.requestId !== request.requestId));
      operationToast.success({ title: "Deferred charge confirmed",
        description: installment
          ? `EGP ${Number(amount).toLocaleString("en-US")} was added to installment ${installment.reference}, due ${formatDateTime(installment.dueDate)}. Your approved extra hours are active.`
          : `EGP ${Number(amount).toLocaleString("en-US")} was recorded and will be added to your next installment when it is created. Your approved extra hours are active.`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to add this charge to your next installment."),
      });
    } finally {
      setConfirmingDeferredRequestId("");
    }
  };

  const openCardCheckout = (request) => {
    window.open(
      `/my/extra-hours-payment/${encodeURIComponent(request.requestId)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  return (
    <AppPageShell
      eyebrow="ADVISING STUDENT"
      title="Extra-hours requests."
      description="Choose whether you intend to pay an approved request now or add its amount to your next university installment."
      backTo="/home"
      backLabel="Home"
      actions={
        <>
          <Link className="secondary-button" to="/my/extra-hours-requests/history">Request history</Link>
          <Link className="secondary-button" to="/my/payment-history">View payment history</Link>
        </>
      }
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
          const busy = Boolean(savingRequestId || processingPaymentRequestId || confirmingDeferredRequestId);
          const retryableGateway = ["FAILED", "CANCELLED"].includes(request.settlementStatus) &&
            request.settlementOption === "GATEWAY" && request.settlementIntent === "PAY_NOW" &&
            ["FAILED", "CANCELLED"].includes(request.lastPaymentAttempt?.status);
          const pendingGateway = request.settlementStatus === "AWAITING_PAYMENT_CHOICE" &&
            request.settlementOption === "GATEWAY" && request.lastPaymentAttempt?.status === "PENDING";
          const statusLabel = retryableGateway
            ? `Stripe payment ${request.settlementStatus.toLowerCase()}`
            : pendingGateway ? "Stripe payment in progress" : "Awaiting payment choice";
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
                <span className={`status-badge ${retryableGateway ? `workflow-${request.settlementStatus.toLowerCase()}` : "workflow-awaiting_payment_choice"}`}>
                  {statusLabel}
                </span>
              </div>
              <div className="extra-hours-choice-items">
                {request.requestedItems.map((item, index) => (
                  <div className="extra-hours-choice-item" key={`${request.requestId}-${item.courseId || index}`}>
                    <span><strong>{item.code}</strong>{item.name ? ` · ${item.name}` : ""}</span>
                    <span>{item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
                    <span>Price Per Hour: {coursePricePerHour(item) === null ? "Unavailable" : formatCurrency(coursePricePerHour(item))}</span>
                    <strong>{formatCurrency(item.subtotal)}</strong>
                  </div>
                ))}
              </div>
              {request.decisionNote ? <p className="detail-note">Coordinator note: {request.decisionNote}</p> : null}
              <div className="extra-hours-choice-total">
                <span>{request.totalRequestedHours} extra hours</span>
                <strong>{formatCurrency(request.totalCost)}</strong>
              </div>
              {retryableGateway || pendingGateway ? (
                <div className="extra-hours-choice-actions" aria-label={pendingGateway ? "Continue Stripe payment" : "Retry Stripe payment"}>
                  <button
                    className="extra-hours-pay-now-choice"
                    type="button"
                    disabled={busy}
                    onClick={() => openCardCheckout(request)}
                  >
                    {pendingGateway ? "Continue Stripe test payment" : "Retry Stripe test payment"}
                  </button>
                </div>
              ) : (
                <div className="extra-hours-choice-actions" aria-label="Choose a settlement path">
                  {CHOICES.map((choice) => (
                  <button
                    className={choice.value === "PAY_NOW" ? "extra-hours-pay-now-choice" : "extra-hours-installment-choice"}
                    type="button"
                    key={choice.value}
                    disabled={busy}
                    aria-pressed={request.settlementIntent === choice.value}
                    onClick={() => handleChoose(request, choice.value)}
                  >
                    {saving ? "Saving choice..." : choice.label}
                  </button>
                  ))}
                </div>
              )}
              {!retryableGateway && request.settlementIntent === "NEXT_INSTALLMENT" ? (
                <div className="extra-hours-choice-actions" aria-label="Confirm deferred charge">
                  <button
                    className="extra-hours-installment-choice"
                    type="button"
                    disabled={busy}
                    onClick={() => handleConfirmDeferredCharge(request)}
                  >
                    {confirmingDeferredRequestId === request.requestId
                      ? "Adding to installment..."
                      : `Confirm EGP ${Number(request.totalCost).toLocaleString("en-US")} on next installment`}
                  </button>
                </div>
              ) : null}
              <p className="detail-note extra-hours-choice-note">
                {pendingGateway
                  ? "This payment is open in Stripe test mode. Continue checkout to finish it; payment details are entered on Stripe and are not stored by this application."
                  : retryableGateway
                  ? "The previous Stripe test payment did not complete. Retry it from Stripe Checkout; no card details are sent to or stored by this application."
                  : request.settlementIntent === "NEXT_INSTALLMENT"
                    ? "Your request stays Awaiting Payment Choice until you confirm. Confirmation adds one outstanding charge to the next installment and activates the approved courses; it does not charge your wallet or gateway."
                    : "Your request stays Awaiting Payment Choice until the selected path is confirmed. Saving a choice here does not charge your wallet, contact a payment gateway, add an installment charge, or activate courses."}
              </p>
            </section>
          );
        })}
      </div>
      {payNowRequest ? (
        <ExtraHoursPaymentWindow
          request={payNowRequest}
          onClose={() => {
            setPayNowRequest(null);
            setPaymentFailureOpen(false);
          }}
          onPayWithWallet={() => handlePayment(payNowRequest, "WALLET")}
          onPayWithCard={() => openCardCheckout(payNowRequest)}
          busy={processingPaymentRequestId === payNowRequest.requestId}
          insufficientBalance={paymentFailureOpen}
          onCloseInsufficientBalance={() => setPaymentFailureOpen(false)}
        />
      ) : null}
    </AppPageShell>
  );
}
