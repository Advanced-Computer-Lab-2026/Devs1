import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  getMySlotChangeRequests,
  withdrawSlotChangeRequest,
  getSlotChangeErrorMessage,
} from "../api/slotChangeApi";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";

const STATUS_BADGE_STYLES = {
  PENDING: {
    background: "rgba(234, 179, 8, 0.15)",
    color: "#fde047",
    border: "1px solid rgba(234, 179, 8, 0.3)",
  },
  APPROVED: {
    background: "rgba(86, 199, 160, 0.15)",
    color: "#56c7a0",
    border: "1px solid rgba(86, 199, 160, 0.3)",
  },
  REJECTED: {
    background: "rgba(239, 68, 68, 0.15)",
    color: "#fca5a5",
    border: "1px solid rgba(239, 68, 68, 0.3)",
  },
  WITHDRAWN: {
    background: "rgba(148, 163, 184, 0.15)",
    color: "#94a3b8",
    border: "1px solid rgba(148, 163, 184, 0.25)",
  },
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
};

const formatSlot = (slot) => {
  if (!slot) return "—";
  return `${slot.day || ""} ${slot.startTime || ""}–${slot.endTime || ""} @ ${slot.room || ""}`.trim();
};

export default function MySlotChangeRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionFeedback, setActionFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [withdrawingId, setWithdrawingId] = useState(null);

  useEffect(() => {
    let cancelled = false;

    getMySlotChangeRequests()
      .then((res) => {
        if (!cancelled) setRequests(res.data.requests || []);
      })
      .catch((err) => {
        if (!cancelled) setError(getSlotChangeErrorMessage(err, "Unable to load your slot-change requests."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, []);

  const handleWithdraw = async (requestId) => {
    setWithdrawingId(requestId);
    setActionFeedback("");
    setActionError("");

    try {
      const res = await withdrawSlotChangeRequest(requestId);
      setActionFeedback(res.data?.message || "Slot-change request withdrawn successfully.");
      setRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: "WITHDRAWN",
                withdrawnAt: res.data?.request?.withdrawnAt || new Date().toISOString(),
              }
            : r
        )
      );
    } catch (err) {
      setActionError(
        getSlotChangeErrorMessage(err, "Unable to withdraw this slot-change request.")
      );
    } finally {
      setWithdrawingId(null);
    }
  };

  return (
    <AppPageShell
      eyebrow="SLOT-CHANGE REQUESTS"
      title="My slot-change requests."
      description="Track each request, its status, and the Advisor or Coordinator response, including any approved replacement slot."
      backTo="/home"
      backLabel="Back to overview"
    >
      {actionFeedback ? (
        <div
          className="feedback feedback-success"
          role="status"
          style={{
            marginBottom: "18px",
            padding: "12px 16px",
            background: "rgba(86, 199, 160, 0.15)",
            border: "1px solid rgba(86, 199, 160, 0.35)",
            borderRadius: "8px",
            color: "#56c7a0",
            fontSize: "14px",
          }}
        >
          {actionFeedback}
        </div>
      ) : null}

      {actionError ? (
        <div
          className="feedback feedback-error"
          role="alert"
          style={{
            marginBottom: "18px",
            padding: "12px 16px",
            background: "rgba(239, 68, 68, 0.15)",
            border: "1px solid rgba(239, 68, 68, 0.35)",
            borderRadius: "8px",
            color: "#fca5a5",
            fontSize: "14px",
          }}
        >
          {actionError}
        </div>
      ) : null}

      {loading ? (
        <div className="admin-panel">
          <p className="admin-hint loading-indicator">Loading your requests...</p>
        </div>
      ) : error ? (
        <div className="admin-panel error-panel">
          <p className="error-message">{error}</p>
        </div>
      ) : (
        <div className="stacked-panels">
          {!requests.length ? (
            <div className="admin-panel">
              <p className="admin-hint">You have not submitted any slot-change requests yet.</p>
            </div>
          ) : (
            requests.map((request) => (
              <div key={request.id} className="admin-panel request-card">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{request.course?.code || "Course"}</h3>
                    <p className="admin-hint">{request.course?.name || ""}</p>
                  </div>
                  <span
                    className="status-badge"
                    style={STATUS_BADGE_STYLES[request.status] || STATUS_BADGE_STYLES.PENDING}
                  >
                    {request.status}
                  </span>
                </div>

                <div className="request-meta-grid">
                  <div>
                    <strong>Component</strong>
                    <p>{request.componentType}</p>
                  </div>
                  <div>
                    <strong>Current slot</strong>
                    <p>{formatSlot(request.currentSlot)}</p>
                  </div>
                  <div>
                    <strong>Requested slot</strong>
                    <p>{formatSlot(request.requestedReplacementSlot)}</p>
                  </div>
                  <div>
                    <strong>Submitted</strong>
                    <p>{formatDateTime(request.submittedAt)}</p>
                  </div>
                </div>

                {request.preferenceNote ? (
                  <div className="info-block">
                    <strong>Preference note</strong>
                    <p>{request.preferenceNote}</p>
                  </div>
                ) : null}

                {request.status === "APPROVED" && request.approvedReplacementSlot ? (
                  <div className="info-block success-block">
                    <strong>Approved replacement slot</strong>
                    <p>{formatSlot(request.approvedReplacementSlot)}</p>
                  </div>
                ) : null}

                {request.responseNote ? (
                  <div className="info-block">
                    <strong>Advisor/Coordinator response</strong>
                    <p>{request.responseNote}</p>
                  </div>
                ) : null}

                {request.decidedAt ? (
                  <p className="admin-hint">Decided {formatDateTime(request.decidedAt)}</p>
                ) : null}

                {request.withdrawnAt ? (
                  <p className="admin-hint">Withdrawn {formatDateTime(request.withdrawnAt)}</p>
                ) : null}

                {request.status === "PENDING" && (
                  <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--ui-line, rgba(255, 255, 255, 0.08))" }}>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{
                        color: "#fca5a5",
                        borderColor: "rgba(239, 68, 68, 0.4)",
                        background: "rgba(239, 68, 68, 0.08)",
                        fontSize: "13px",
                        padding: "8px 16px",
                      }}
                      disabled={withdrawingId === request.id}
                      onClick={() => handleWithdraw(request.id)}
                    >
                      {withdrawingId === request.id ? "Withdrawing..." : "Withdraw request"}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      <div style={{ marginTop: "18px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
        {/* Requirement 40: new requests are made from the schedule under review. */}
        <Link className="secondary-button" to="/my/schedule">Request a slot change from my schedule</Link>
        <Link className="secondary-button" to="/home">Back to home</Link>
      </div>
    </AppPageShell>
  );
}
