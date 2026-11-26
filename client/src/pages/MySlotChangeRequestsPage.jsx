import StudentDataSkeleton from "../components/StudentDataSkeleton";
import { formatTime, formatTimestamp } from "../utils/timeFormat";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { operationToast } from "../utils/operationToast";
import {
  getMySlotChangeRequests,
  withdrawSlotChangeRequest,
  getSlotChangeErrorMessage,
} from "../api/slotChangeApi";
import AppPageShell from "./AppPageShell";
import { getStudentSchedule } from "../api/scheduleApi";
import LoadingIndicator from "../components/LoadingIndicator";
import "./coordinator.css";
import "./mySlotChangeRequests.css";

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
  return formatTimestamp(date);
};

const formatSlot = (slot) => {
  if (!slot) return "—";
  return `Group ${slot.groupNumber} · ${slot.day || ""} ${formatTime(slot.startTime)}–${formatTime(slot.endTime)} @ ${slot.room || ""}`.trim();
};

export default function MySlotChangeRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [withdrawingId, setWithdrawingId] = useState(null);
  const [scheduleState, setScheduleState] = useState(null);

  useEffect(() => {
    let cancelled = false;

    // Read the same current schedule used by the schedule page. This only
    // controls the navigation affordance; submission rules remain unchanged.
    getStudentSchedule()
      .then(({ data }) => {
        if (!cancelled) setScheduleState({ status: data?.status });
      })
      .catch((err) => {
        if (!cancelled) setScheduleState({ error: err.response?.status !== 404 });
      });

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
    setActionError("");

    try {
      const res = await withdrawSlotChangeRequest(requestId);
      operationToast.success({ title: "Slot-change request withdrawn", description: res.data?.message || "Slot-change request withdrawn successfully." });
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
      className="my-slot-change-requests"
      eyebrow="SLOT-CHANGE REQUESTS"
      title="My slot-change requests."
      description="Track each request, its status, and the Advisor or Coordinator response, including any approved replacement slot."
      backTo="/home"
      backLabel="Back to overview"
    >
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
        <StudentDataSkeleton kind="slot-requests" label="Loading your requests..." />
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

                {["APPROVED", "REJECTED"].includes(request.status) ? (
                  <div className="info-block">
                    <strong>{request.status === "APPROVED" ? "Approval response" : "Rejection response"}</strong>
                    <p>
                      {request.decidedBy
                        ? `${request.decidedBy.fullName} (${request.decidedBy.role === "COORDINATOR" ? "Coordinator" : "Advisor"})`
                        : "Responder details unavailable"}
                    </p>
                    <p>{request.responseNote || "No response note."}</p>
                  </div>
                ) : null}

                {request.decidedAt ? (
                  <p className="admin-hint">Decided {formatDateTime(request.decidedAt)}</p>
                ) : null}

                {request.status === "WITHDRAWN" ? (
                  <div className="info-block">
                    <strong>Withdrawal details</strong>
                    <p className="admin-hint">Withdrawn {formatDateTime(request.withdrawnAt)}</p>
                  </div>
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
                      disabled={Boolean(withdrawingId)}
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
        {!scheduleState ? <LoadingIndicator>Checking your schedule status...</LoadingIndicator>
          : scheduleState.error ? <p className="admin-hint" role="alert">Unable to check your schedule status. Reload this page to try again.</p>
            : scheduleState.status === "READY_FOR_STUDENT_REVIEW" ? (
              <Link className="secondary-button" to="/my/schedule">Request a slot change from my schedule</Link>
            ) : <p className="admin-hint" role="status">Your schedule must be ready for student review before you can submit a new slot-change request.</p>}
      </div>
    </AppPageShell>
  );
}
