import StudentDataSkeleton from "../components/StudentDataSkeleton";
import { formatTime, formatTimestamp } from "../utils/timeFormat";
import { useEffect, useState } from "react";
import NewSlotChangeRequestModal from "./NewSlotChangeRequestModal";
import { operationToast } from "../utils/operationToast";
import { captureOperationFeedback } from "../utils/operationFeedback";
import {
  getMySlotChangeRequests,
  withdrawSlotChangeRequest,
  getSlotChangeErrorMessage,
} from "../api/slotChangeApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import { useAuth } from "../context/useAuth";
import { SkeletonLine } from "../components/ContentSkeleton";
import { getStudentSchedule } from "../api/scheduleApi";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import "./coordinator.css";
import "./mySlotChangeRequests.css";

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
  const { user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [withdrawingId, setWithdrawingId] = useState(null);
  const [scheduleState, setScheduleState] = useState(null);
  const [newRequestOpen, setNewRequestOpen] = useState(false);
  const [advisingDeadline, setAdvisingDeadline] = useState(null);
  const [advisingDeadlinePassed, setAdvisingDeadlinePassed] = useState(false);

  // Grey out the button as soon as the deadline passes, even with the page open.
  useEffect(() => {
    const deadlineTime = advisingDeadline ? new Date(advisingDeadline).getTime() : NaN;
    if (!Number.isFinite(deadlineTime)) return undefined;
    const remaining = deadlineTime - Date.now();
    if (remaining <= 0) return undefined; // already set when the term loaded
    const timer = window.setTimeout(() => setAdvisingDeadlinePassed(true), Math.min(remaining + 1, 2147483647));
    return () => window.clearTimeout(timer);
  }, [advisingDeadline]);

  useEffect(() => {
    let cancelled = false;

    // Requirement 40 (E41): requests are only available before the advising
    // deadline. If the term cannot be read, the server still enforces it.
    getActiveAcademicTerm()
      .then(({ data }) => {
        if (cancelled) return;
        const deadline = data?.term?.advisingDeadline || null;
        const deadlineTime = deadline ? new Date(deadline).getTime() : NaN;
        setAdvisingDeadline(deadline);
        setAdvisingDeadlinePassed(Number.isFinite(deadlineTime) && Date.now() > deadlineTime);
      })
      .catch(() => {});

    // Read the same current schedule used by the schedule page. This only
    // controls the navigation affordance; submission rules remain unchanged.
    getStudentSchedule()
      .then(({ data }) => {
        if (!cancelled) setScheduleState({ status: data?.status });
      })
      .catch((err) => {
        if (cancelled) return;
        // Requirements 80 and 82: a draft or reopened schedule is hidden from the
        // student (403); that is not an error, so explain it instead.
        if (err.response?.status === 403) setScheduleState({ status: "NOT_READY" });
        else setScheduleState({ error: err.response?.status !== 404 });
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
      operationToast.success({ key: "slot-change-withdraw", title: "Slot-change request withdrawn", description: res.data?.message || "Slot-change request withdrawn successfully." });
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
      const text = getSlotChangeErrorMessage(err, "Unable to withdraw this slot-change request.");
      setActionError(text);
      captureOperationFeedback("error", { key: "slot-change-withdraw", title: "Unable to withdraw request", description: text });
    } finally {
      setWithdrawingId(null);
    }
  };

  const deadlineLabel = advisingDeadlinePassed ? formatDateTime(advisingDeadline) : "";

  return (
    <div className="directory-body-scroll my-slot-change-directory">
    <AdvisingDirectoryLayout title="My slot-change requests" backTo="/home" backLabel="Home"
      preferHistory={user?.role === "STUDENT" && user?.studentType === "ADVISING"}
      busy={loading || !scheduleState} headerStudentCount={loading ? "Loading..." : `${requests.length} request${requests.length === 1 ? "" : "s"}`}>
      <div className="my-slot-change-content">
      <p className="admin-hint my-slot-change-description">Track each request, its status, and the Advisor or Coordinator response, including any approved replacement slot.</p>
      <div className="my-slot-change-new-request">
        {!scheduleState ? <div className="my-slot-change-status-skeleton" aria-busy="true">
          <span className="skeleton-status" role="status">Checking your schedule status...</span>
          <SkeletonLine width="330px" />
        </div> : scheduleState.error ? <p className="admin-hint" role="alert">Unable to check your schedule status. Reload this page to try again.</p>
          : scheduleState.status === "READY_FOR_STUDENT_REVIEW" ? (
            advisingDeadlinePassed ? (
              <div className="my-slot-change-deadline">
                <button type="button" className="primary-button" disabled aria-describedby="slot-change-deadline-message">New request</button>
                <span className="my-slot-change-deadline-message" id="slot-change-deadline-message" role="status">
                  Advising deadline has passed{deadlineLabel ? ` (${deadlineLabel})` : ""}. You can no longer submit a slot-change request.
                </span>
              </div>
            ) : (
              <button type="button" className="primary-button" onClick={() => setNewRequestOpen(true)}>New request</button>
            )
          ) : scheduleState.status === "NOT_READY" ? (
            <p className="admin-hint" role="status">Your Advisor is still preparing your schedule. You can request a slot change once it is ready for your review.</p>
          ) : <p className="admin-hint" role="status">Your schedule must be ready for student review before you can submit a new slot-change request.</p>}
      </div>
      {actionError ? (
        <div
          className="feedback feedback-error"
          role="alert"
        >
          {actionError}
        </div>
      ) : null}

      {loading ? (
        <StudentDataSkeleton kind="slot-requests" label="Loading your requests..." />
      ) : error ? (
        <div className="admin-panel error-panel">
          <p className="error-message" role="alert">{error}</p>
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
                    data-status={request.status}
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
                      className="secondary-button action-text-button slot-withdraw-button"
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

      </div>
    </AdvisingDirectoryLayout>
    {newRequestOpen && <NewSlotChangeRequestModal onClose={() => setNewRequestOpen(false)}
      onScheduleLoaded={(schedule) => setScheduleState({ status: schedule.status })}
      onSubmitted={() => {
        setNewRequestOpen(false);
        getMySlotChangeRequests().then(({ data }) => { setRequests(data.requests || []); setError(""); })
          .catch(() => setActionError("Your request was submitted, but the list could not be refreshed. Reload this page to see it."));
      }} />}
    </div>
  );
}
