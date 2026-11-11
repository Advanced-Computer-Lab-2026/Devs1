import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  getMyExtraHoursRequestsAwaitingChoice,
  confirmMyExtraHoursDeferredCharge,
  payMyExtraHoursRequest,
  saveMyExtraHoursSettlementChoice,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import ExtraHoursPaymentWindow from "./ExtraHoursPaymentWindow";
import ExtraHoursRequestHistory from "./ExtraHoursRequestHistory";
import { formatDateTime, seasonLabel } from "./advisingFormat";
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
  const [historyRefreshVersion, setHistoryRefreshVersion] = useState(0);
  const [payNowRequest, setPayNowRequest] = useState(null);
  const [paymentFailureOpen, setPaymentFailureOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const paymentTriggerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let latestLoad = 0;
    let activeRefresh = null;
    const refreshRequests = (showLoading = false) => {
      if (activeRefresh) return activeRefresh;
      const loadId = ++latestLoad;
      if (showLoading) setLoading(true);
      activeRefresh = getMyExtraHoursRequestsAwaitingChoice()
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
        activeRefresh = null;
        if (!cancelled && loadId === latestLoad) setLoading(false);
      });
      return activeRefresh;
    };

    const refreshOnReturn = () => {
      if (document.visibilityState === "visible" && !activeRefresh) {
        refreshRequests();
        setHistoryRefreshVersion(current => current + 1);
      }
    };

    refreshRequests(true);
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, [attempt]);

  const handleChoose = async (request, settlementIntent, trigger) => {
    if (savingRequestId || processingPaymentRequestId) return;
    if (settlementIntent === "PAY_NOW") paymentTriggerRef.current = trigger;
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
      setFeedback({
        type: "success",
        text: `${response.data.message} This records your preferred path only; it does not process a payment or add a charge.`,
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
      setHistoryRefreshVersion(current => current + 1);
      setFeedback({ type: "success", text: response.data.message });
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
      setHistoryRefreshVersion((current) => current + 1);
      setFeedback({
        type: "success",
        text: installment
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
      title="Extra-hours requests"
      description="Choose whether you intend to pay an approved request now or add its amount to your next university installment."
      backTo="/home"
      backLabel="Home"
      actions={<Link className="secondary-button" to="/my/payment-history">Payment history</Link>}
    >
      {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p>
        <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
      </div> : null}
      {feedback ? (
        <p className={feedback.type === "error" ? "feedback feedback-error" : "feedback"}
          role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p>
      ) : null}
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading approved requests...</p> : null}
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
          const statusLabel = retryableGateway
            ? `Gateway payment ${request.settlementStatus.toLowerCase()}`
            : "Awaiting payment choice";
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
              <details className="request-row-details"><summary>Course and cost details</summary>
              <div className="extra-hours-choice-items">
                {request.requestedItems.map((item, index) => (
                  <div className="extra-hours-choice-item" key={`${request.requestId}-${item.courseId || index}`}>
                    <span><strong>{item.code}</strong>{item.name ? ` · ${item.name}` : ""}</span>
                    <span>{item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
                    <span>{formatCurrency(item.pricePerHour)} per hour</span>
                    <strong>{formatCurrency(item.subtotal)}</strong>
                  </div>
                ))}
              </div>
              {request.decisionNote ? <p className="detail-note">Coordinator note: {request.decisionNote}</p> : null}
              </details>
              <div className="extra-hours-choice-total">
                <span>{request.totalRequestedHours} extra hours</span>
                <strong>{formatCurrency(request.totalCost)}</strong>
              </div>
              {retryableGateway ? (
                <div className="extra-hours-choice-actions" aria-label="Retry gateway payment">
                  <button
                    className="extra-hours-pay-now-choice"
                    type="button"
                    disabled={busy}
                    onClick={() => openCardCheckout(request)}
                  >
                    Retry gateway payment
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
                    onClick={(event) => handleChoose(request, choice.value, event.currentTarget)}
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
                {retryableGateway
                  ? "The previous local gateway attempt did not complete. Retry it from the sandbox checkout; no card details are sent or stored."
                  : request.settlementIntent === "NEXT_INSTALLMENT"
                    ? "Your request stays Awaiting Payment Choice until you confirm. Confirmation adds one outstanding charge to the next installment and activates the approved courses; it does not charge your wallet or gateway."
                    : "Your request stays Awaiting Payment Choice until the selected path is confirmed. Saving a choice here does not charge your wallet, contact a payment gateway, add an installment charge, or activate courses."}
              </p>
            </section>
          );
        })}
      </div>
      <ExtraHoursRequestHistory refreshVersion={historyRefreshVersion} />
      {payNowRequest ? (
        <ExtraHoursPaymentWindow
          request={payNowRequest}
          returnFocusRef={paymentTriggerRef}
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
