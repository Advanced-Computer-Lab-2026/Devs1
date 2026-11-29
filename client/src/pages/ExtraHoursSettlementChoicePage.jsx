import { useEffect, useState } from "react";
import {
  getMyExtraHoursRequestsAwaitingChoice,
  confirmMyExtraHoursDeferredCharge,
  payMyExtraHoursRequest,
  saveMyExtraHoursSettlementChoice,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { captureOperationFeedback } from "../utils/operationFeedback";
import ExtraHoursPaymentWindow from "./ExtraHoursPaymentWindow";
import ExtraHoursRequestDirectory from "./ExtraHoursRequestDirectory";
import { formatDateTime } from "./advisingFormat";
import "./extraHoursSettlement.css";

// Requirement 91 (E91): after a cancelled or failed Stripe attempt the request
// still awaits a payment choice, so every option stays available.
const isRetryableGateway = (request) => ["FAILED", "CANCELLED"].includes(request?.settlementStatus) &&
  request.settlementOption === "GATEWAY" && request.settlementIntent === "PAY_NOW" &&
  ["FAILED", "CANCELLED"].includes(request.lastPaymentAttempt?.status);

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
        if (!showLoading) setHistoryRefreshVersion((current) => current + 1);
        setMessage("");
        setPayNowRequest((current) => {
          if (!current) return null;
          return refreshedRequests.find((item) => item.requestId === current.requestId &&
            (item.settlementStatus === "AWAITING_PAYMENT_CHOICE" || isRetryableGateway(item))) || null;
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

  const reportActionError = (feedback) => {
    setFeedback(feedback);
    captureOperationFeedback("error", { key: "extra-hours-action", title: "Unable to complete request", description: feedback.text });
  };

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
      operationToast.success({ key: "extra-hours-action", title: "Settlement choice saved",
        description: `${response.data.message} This records your preference; no payment or charge has been made.`,
      });
    } catch (error) {
      reportActionError({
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
      setHistoryRefreshVersion((current) => current + 1);
      operationToast.success({ key: "extra-hours-action", title: "Extra-hours payment completed", description: response.data.message });
    } catch (error) {
      if (method === "WALLET" && error.response?.status === 402) {
        setPaymentFailureOpen(true);
        captureOperationFeedback("error", { key: "extra-hours-action", title: "Insufficient wallet balance", description: getApiErrorMessage(error, "Your wallet balance is insufficient for this payment.") });
        return;
      }
      reportActionError({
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
      operationToast.success({ key: "extra-hours-action", title: "Deferred charge confirmed",
        description: installment
          ? `EGP ${Number(amount).toLocaleString("en-US")} was added to installment ${installment.reference}, due ${formatDateTime(installment.dueDate)}. Your approved extra hours are active.`
          : `EGP ${Number(amount).toLocaleString("en-US")} was recorded and will be added to your next installment when it is created. Your approved extra hours are active.`,
      });
    } catch (error) {
      reportActionError({
        type: "error",
        text: getApiErrorMessage(error, "Unable to add this charge to your next installment."),
      });
    } finally {
      setConfirmingDeferredRequestId("");
    }
  };

  const openCardCheckout = (request) => {
    const checkoutUrl = `/my/extra-hours-payment/${encodeURIComponent(request.requestId)}`;
    // A stable target name makes every card checkout reuse one dedicated tab.
    const checkoutWindow = window.open(checkoutUrl, "extra-hours-stripe-checkout");
    if (!checkoutWindow) {
      reportActionError({
        type: "error",
        text: "Your browser blocked the Stripe checkout tab. Allow pop-ups for this site, then try again.",
      });
    }
  };

  const renderSettlement = (requestId) => {
    const request = requests.find((item) => item.requestId === requestId);
    if (!request) return null;
    const saving = savingRequestId === request.requestId;
    const busy = Boolean(savingRequestId || processingPaymentRequestId || confirmingDeferredRequestId);
    const retryableGateway = isRetryableGateway(request);
    const pendingGateway = request.settlementStatus === "AWAITING_PAYMENT_CHOICE" &&
      request.settlementOption === "GATEWAY" && request.lastPaymentAttempt?.status === "PENDING";
    return (
      <section className="extra-hours-choice-card" aria-label="Settlement options">
        <h3>Settlement options</h3>
        {pendingGateway ? (
          <div className="extra-hours-choice-actions" aria-label="Continue Stripe payment">
            <button
              className="extra-hours-pay-now-choice"
              type="button"
              disabled={busy}
              onClick={() => openCardCheckout(request)}
            >
              Continue Stripe test payment
            </button>
          </div>
        ) : retryableGateway ? (
          <div className="extra-hours-choice-actions" aria-label="Retry or choose another payment option">
            <button
              className="extra-hours-pay-now-choice"
              type="button"
              disabled={busy}
              onClick={() => openCardCheckout(request)}
            >
              Retry Stripe test payment
            </button>
            <button
              className="extra-hours-pay-now-choice action-text-button"
              type="button"
              disabled={busy}
              onClick={() => { setPayNowRequest(request); setPaymentFailureOpen(false); }}
            >
              Pay from wallet
            </button>
            <button
              className="extra-hours-installment-choice action-text-button"
              type="button"
              disabled={busy}
              onClick={() => handleChoose(request, "NEXT_INSTALLMENT")}
            >
              {saving ? "Saving choice..." : "Add to next university installment"}
            </button>
          </div>
        ) : (
          <div className="extra-hours-choice-actions" aria-label="Choose a settlement path">
            {CHOICES.map((choice) => (
            <button
              className={(choice.value === "PAY_NOW" ? "extra-hours-pay-now-choice" : "extra-hours-installment-choice") + " action-text-button"}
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
              className="extra-hours-installment-choice action-text-button"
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
            ? "The previous Stripe test payment did not complete, and nothing was charged. Choose how to settle this request: retry Stripe Checkout, pay from your wallet, or add the amount to your next installment. No card details are sent to or stored by this application."
            : request.settlementIntent === "NEXT_INSTALLMENT"
              ? "Your request stays Awaiting Payment Choice until you confirm. Confirmation adds one outstanding charge to the next installment and activates the approved courses; it does not charge your wallet or gateway."
              : "Your request stays Awaiting Payment Choice until the selected path is confirmed. Saving a choice here does not charge your wallet, contact a payment gateway, add an installment charge, or activate courses."}
        </p>

      </section>
    );
  };

  return (
    <ExtraHoursRequestDirectory
      actionableRequests={requests}
      choicesLoading={loading}
      choiceMessage={message}
      refreshVersion={historyRefreshVersion}
      feedback={feedback}
      busy={Boolean(savingRequestId || processingPaymentRequestId || confirmingDeferredRequestId)}
      renderSettlement={renderSettlement}
      onClosePayment={() => { setPayNowRequest(null); setPaymentFailureOpen(false); }}
      paymentOverlay={payNowRequest ? (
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
    />
  );
}
