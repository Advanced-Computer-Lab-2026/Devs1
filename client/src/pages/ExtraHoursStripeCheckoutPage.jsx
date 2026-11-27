import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  cancelMyExtraHoursStripeCheckout,
  createMyExtraHoursStripeCheckout,
  getMyExtraHoursStripePaymentStatus,
  getMyExtraHoursRequestForCheckout,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import { useAuth } from "../context/useAuth";
import { coursePricePerHour, seasonLabel } from "./advisingFormat";
import "./extraHoursSettlement.css";

const formatCurrency = (amount) =>
  `EGP ${Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const delay = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

export default function ExtraHoursStripeCheckoutPage() {
  const { user } = useAuth();
  const { requestId } = useParams();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState("");
  const [sessionId, setSessionId] = useState("");

  const checkStatus = useCallback(async (currentSessionId) => {
    setSessionId(currentSessionId);
    setSubmitting(true);
    setMessage("");
    try {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const response = await getMyExtraHoursStripePaymentStatus(requestId, currentSessionId);
        const { attemptStatus } = response.data.payment;
        if (attemptStatus === "SUCCESS") {
          setResult("success");
          return;
        }
        if (attemptStatus === "FAILED" || attemptStatus === "CANCELLED") {
          setResult(attemptStatus.toLowerCase());
          return;
        }
        if (attempt < 19) await delay(1500);
      }
      setResult("pending");
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to confirm the Stripe payment status."));
      setResult("pending");
    } finally {
      setSubmitting(false);
      setLoading(false);
    }
  }, [requestId]);

  const startCheckout = useCallback(async () => {
    setSubmitting(true);
    setLoading(true);
    setMessage("");
    try {
      const response = await createMyExtraHoursStripeCheckout(requestId);
      const checkout = response.data.checkout;
      if (checkout.url) {
        window.location.assign(checkout.url);
        return;
      }
      if (checkout.awaitingConfirmation && checkout.sessionId) {
        await checkStatus(checkout.sessionId);
        return;
      }
      throw new Error("Stripe did not return a hosted test checkout URL.");
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to open Stripe test checkout."));
      setLoading(false);
      setSubmitting(false);
    }
  }, [checkStatus, requestId]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const stripeStatus = params.get("stripe");
    const returnedSessionId = params.get("session_id");

    const initialize = async () => {
      try {
        if (stripeStatus === "success" && returnedSessionId) {
          if (!cancelled) await checkStatus(returnedSessionId);
          return;
        }
        if (stripeStatus === "cancelled") {
          const response = await cancelMyExtraHoursStripeCheckout(requestId);
          if (cancelled) return;
          if (["FAILED", "CANCELLED"].includes(response.data.payment.status)) {
            setResult("cancelled");
          } else {
            setResult("pending");
            setMessage("Stripe is still confirming this payment. Check the status again in a moment.");
          }
          setLoading(false);
          return;
        }

        const response = await getMyExtraHoursRequestForCheckout(requestId);
        if (cancelled) return;
        setRequest(response.data.request);
        await startCheckout();
      } catch (error) {
        if (!cancelled) {
          setMessage(getApiErrorMessage(error, "Unable to open this Stripe test checkout."));
          setLoading(false);
        }
      }
    };

    initialize();
    return () => { cancelled = true; };
  }, [checkStatus, requestId, startCheckout]);

  const term = request?.academicTerm
    ? `${seasonLabel(request.academicTerm.season)} ${request.academicTerm.academicYear}`
    : "Academic term unavailable";

  return (
    <AppPageShell
      eyebrow="STRIPE TEST CHECKOUT"
      title="Extra-hours payment."
      description="Your payment is handled on Stripe’s hosted test page. This sandbox uses test mode and does not charge real money; card details are not sent to or stored by this application."
      backTo="/my/extra-hours-requests"
      backLabel="Extra-hours requests"
      preferHistory={user?.role === "STUDENT" && user?.studentType === "ADVISING"}
    >
      {message ? <p className={result === "pending" ? "feedback" : "feedback feedback-error"}
        role={result === "pending" ? "status" : "alert"}>{message}</p> : null}
      {loading && !result ? <p className="admin-hint loading-indicator" role="status">
        {submitting
          ? new URLSearchParams(window.location.search).get("stripe") === "success"
            ? "Confirming payment with Stripe…"
            : "Connecting to Stripe test mode…"
          : "Loading payment status…"}
      </p> : null}
      {request && !result ? (
        <section className="admin-panel extra-hours-stripe-summary">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Approved extra-hours request</h2>
              <p className="section-meta">{term}</p>
            </div>
            <span className="status-badge workflow-awaiting_payment_choice">Awaiting payment</span>
          </div>
          {request.requestedItems.map((item, index) => (
            <div className="extra-hours-stripe-item" key={`${request.requestId}-${item.courseId || index}`}>
              <div><strong>{item.code}</strong>{item.name ? <span className="extra-hours-pay-course-name">{item.name}</span> : null}</div>
              <span>{item.requestedHours} hour{item.requestedHours === 1 ? "" : "s"}</span>
              <span>Price per hour: {coursePricePerHour(item) === null ? "Unavailable" : formatCurrency(coursePricePerHour(item))}</span>
              <strong>{formatCurrency(item.subtotal)}</strong>
            </div>
          ))}
          <div className="extra-hours-pay-total">
            <span>{request.totalRequestedHours} requested hours</span>
            <strong>{formatCurrency(request.totalCost)}</strong>
          </div>
          {message ? <button className="primary-button action-text-button" type="button" disabled={submitting}
            onClick={startCheckout}>{submitting ? "Opening Stripe…" : "Try Stripe checkout again"}</button> : null}
        </section>
      ) : null}
      {result ? (
        <section className="admin-panel extra-hours-stripe-result" aria-live="polite">
          <h2 className="panel-title">
            {result === "success" ? "Test payment confirmed" :
              result === "cancelled" ? "Checkout canceled" :
                result === "failed" ? "Test payment failed" : "Payment confirmation pending"}
          </h2>
          <p>{result === "success"
            ? "Stripe confirmed this test payment. Your approved extra hours are now recorded as paid. No real money was charged."
            : result === "cancelled"
              ? "No payment was completed. You can retry using Stripe test mode."
              : result === "failed"
                ? "Stripe did not complete this test payment. You can retry using Stripe test mode."
                : "The checkout returned, but Stripe has not confirmed the result yet. A successful payment will be applied only after server verification."}</p>
          {result === "success" ? <Link className="primary-button" to="/my/extra-hours-requests/history">View request history</Link> : null}
          {result === "pending" && sessionId ? <button className="secondary-button action-text-button" type="button" disabled={submitting}
            onClick={() => checkStatus(sessionId)}>{submitting ? "Checking…" : "Check payment status"}</button> : null}
          {["cancelled", "failed"].includes(result) ? <button className="primary-button action-text-button" type="button"
            disabled={submitting} onClick={startCheckout}>{submitting ? "Opening Stripe…" : "Retry Stripe test payment"}</button> : null}
        </section>
      ) : null}
    </AppPageShell>
  );
}
