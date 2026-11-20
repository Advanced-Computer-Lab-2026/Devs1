import { formatTime } from "../utils/timeFormat";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { completeSwapRequest, getEligibleSwapRequests, getMySwapRequests, withdrawSwapRequest } from "../api/scheduleApi";
import AppPageShell from "./AppPageShell";
import ActivityGroupLabels from "./ActivityGroupLabels";
import "./schedule.css";

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function CompactSchedule({ schedule }) {
  const activitiesByDay = Object.fromEntries(dayNames.map((day) => [day, []]));
  (schedule?.weeklyActivities || []).forEach((activity) => {
    if (!activitiesByDay[activity.dayName]) activitiesByDay[activity.dayName] = [];
    activitiesByDay[activity.dayName].push(activity);
  });

  return (
    <div className="weekly-calendar compact-calendar">
      {dayNames.map((day) => (
        <div key={day} className="calendar-day compact-day">
          <div className="day-header"><h5 className="day-name">{day}</h5></div>
          <div className="day-activities">
            {activitiesByDay[day].length ? activitiesByDay[day].map((activity, index) => (
              <div key={`${activity.courseCode}-${index}`} className="activity-slot compact-activity">
                <div className="activity-type-badge" data-type={activity.type.toLowerCase()}>{activity.type}</div>
                <div className="activity-content">
                  <div className="activity-course"><strong>{activity.courseCode}</strong> · {activity.courseName}</div>
                  <ActivityGroupLabels activity={activity} />
                  <div className="activity-time">{formatTime(activity.startTime)} – {formatTime(activity.endTime)}</div>
                  <div className="activity-room">📍 {activity.room}</div>
                </div>
              </div>
            )) : <div className="empty-day">No classes</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

function RequestSchedule({ request, onComplete, completing }) {
  const desiredOptionLabels = (request.desiredOptions || []).map((option) => {
    const tutorials = [...new Set((option.selectedGroups || []).map((group) => group.tutorialGroupNumber).filter(Boolean))];
    const lectures = [...new Set((option.selectedGroups || []).map((group) => group.lectureGroupNumber).filter(Boolean))];
    return `${lectures.length === 1 ? `Lecture ${lectures[0]}` : `Lecture ${option.groupNumber}`}${tutorials.length === 1 ? ` · Tutorial ${tutorials[0]}` : tutorials.length > 1 ? ` · Tutorials ${tutorials.join(", ")}` : ""}`;
  });
  return (
    <div className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Destination Schedule</h3>
        <span className="section-meta">Desired requester schedules: {desiredOptionLabels.length ? desiredOptionLabels.join(", ") : request.desiredGroupNumbers.map((group) => `Lecture ${group}`).join("; ")}</span>
      </div>
      <CompactSchedule schedule={request.schedule} />
      <button className="primary-button" type="button" onClick={() => onComplete(request.requestId)} disabled={completing}>
        {completing ? "Completing..." : `Complete swap into ${request.currentOptionLabel || `Lecture ${request.currentGroupNumber}`}`}
      </button>
    </div>
  );
}

function HistorySchedules({ request }) {
  const schedules = request.displaySchedules?.length
    ? request.displaySchedules
    : request.schedule
      ? [{
        groupNumber: request.myResultingGroupNumber || request.desiredGroupNumbers?.[0],
        description: request.completedByMe ? "Schedule you received" : "Requested destination schedule",
        schedule: request.schedule,
      }]
      : [];
  return schedules.map((item, index) => (
    <section className="swap-history-schedule" key={item.templateId || `${item.groupNumber}-${index}`}>
      <div className="panel-header">
        <h4 className="panel-title">{item.description || `Requested destination · ${item.optionLabel || `Lecture ${item.groupNumber}`}`}</h4>
      </div>
      {request.status !== "WITHDRAWN" && item.resolutionNote && <p className="admin-hint">{item.resolutionNote}</p>}
      <CompactSchedule schedule={item.schedule} />
    </section>
  ));
}

function HistoryRequestCard({ request, activeTermId, pendingRequestId, onWithdraw }) {
  const destinationLabels = request.status === "COMPLETED" && request.completedOptionLabel
    ? [request.completedOptionLabel]
    : request.desiredOptionLabels?.length
      ? request.desiredOptionLabels
      : request.desiredGroupNumbers.map((group) => `Lecture ${group}`);
  return (
    <div className="swap-request-history">
      <div className="panel-header">
        <h3 className="panel-title">{request.currentOptionLabel || `Lecture ${request.currentGroupNumber}`} → {destinationLabels.join("; ")}</h3>
        <span className="status-badge" data-status={request.status.toLowerCase()}>{request.status}</span>
      </div>
      <p className="admin-hint">
        {request.completedByMe
          ? "You completed this request."
          : request.withdrawnForMe
            ? "Your outcome: No longer available. Another selected schedule was accepted first, so your option can no longer be completed. The overall request was completed."
            : request.affectedByRequest
              ? "This request includes an option matching your schedule."
              : "You submitted this request."}
      </p>
      {request.status === "EXPIRED" && (
        <p className="swap-expired-note" role="status">This request expired because the academic term’s schedule swap deadline passed. It can no longer be completed.</p>
      )}
      {request.myResultingGroupNumber && <p className="admin-hint">Your schedule after completion: {request.myResultingOptionLabel || `Lecture ${request.myResultingGroupNumber}`}</p>}
      <p className="admin-hint">Term: {request.academicTerm ? `${request.academicTerm.academicYear} · ${request.academicTerm.season}` : "Term unavailable"}</p>
      <p className="admin-hint">Submitted {new Date(request.submittedAt).toLocaleString(undefined, {
        year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hour12: true, minute: "2-digit",
      })}</p>
      <HistorySchedules request={request} />
      {request.submittedByMe && request.status === "OPEN" && request.academicTerm?.id === activeTermId && (
        <button className="secondary-button" type="button" onClick={() => onWithdraw(request.requestId)} disabled={pendingRequestId === request.requestId}>
          {pendingRequestId === request.requestId ? "Withdrawing..." : "Withdraw request"}
        </button>
      )}
    </div>
  );
}

export default function SwapRequestsPage() {
  const navigate = useNavigate();
  const [openData, setOpenData] = useState(null);
  const [mineData, setMineData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [pendingRequestId, setPendingRequestId] = useState(null);

  const refreshRequests = async () => {
    const [openResponse, mineResponse] = await Promise.all([getEligibleSwapRequests(), getMySwapRequests()]);
    setOpenData(openResponse.data);
    setMineData(mineResponse.data);
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([getEligibleSwapRequests(), getMySwapRequests()])
      .then(([openResponse, mineResponse]) => {
        if (cancelled) return;
        setOpenData(openResponse.data);
        setMineData(mineResponse.data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load swap requests."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refreshOnFocus = () => {
      Promise.all([getEligibleSwapRequests(), getMySwapRequests()])
        .then(([openResponse, mineResponse]) => {
          if (cancelled) return;
          setOpenData(openResponse.data);
          setMineData(mineResponse.data);
          setMessage("");
        })
        .catch((error) => {
          if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to refresh swap requests."));
        });
    };
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, []);

  const handleComplete = async (requestId) => {
    setPendingRequestId(requestId);
    try {
      const response = await completeSwapRequest(requestId);
      operationToast.success({ key: `swap-complete-${requestId}`, title: "Swap completed", description: `Your schedule changed from ${response.data.yourPreviousOptionLabel || `Lecture ${response.data.yourPreviousGroupNumber}`} to ${response.data.yourNewOptionLabel || `Lecture ${response.data.yourNewGroupNumber}`}.`, button: { title: "View schedule", onClick: () => navigate("/my/schedule") } });
      try {
        await refreshRequests();
      } catch {
        operationToast.warning({ key: `swap-complete-${requestId}`, title: "Swap completed; list needs refresh", description: "Open your schedule to see the completed swap.", button: { title: "View schedule", onClick: () => navigate("/my/schedule") } });
      }
    } catch (error) {
      operationToast[error.response?.status === 409 ? "warning" : "error"]({ title: error.response?.status === 409 ? "Swap no longer available" : "Swap failed", description: getApiErrorMessage(error, "Unable to complete this swap.") });
      await refreshRequests().catch(() => {});
    } finally {
      setPendingRequestId(null);
    }
  };

  const handleWithdraw = async (requestId) => {
    setPendingRequestId(requestId);
    try {
      await withdrawSwapRequest(requestId);
      operationToast.success({ key: `swap-withdraw-${requestId}`, title: "Swap request withdrawn", description: "Your swap request was withdrawn." });
      try {
        await refreshRequests();
      } catch {
        operationToast.warning({ key: `swap-withdraw-${requestId}`, title: "Request withdrawn; list needs refresh", description: "Reload the page to see the latest request list." });
      }
    } catch (error) {
      operationToast[error.response?.status === 409 ? "warning" : "error"]({ title: "Withdrawal failed", description: getApiErrorMessage(error, "Unable to withdraw this request.") });
      await refreshRequests().catch(() => {});
    } finally {
      setPendingRequestId(null);
    }
  };

  const submittedRequests = mineData?.requests?.filter((request) =>
    request.submittedByMe || request.completedByMe
  ) || [];

  return (
    <AppPageShell
      eyebrow="SCHEDULE SWAP"
      title="Swap requests"
      description="Review requests you may complete and track requests you submitted. Student identities are not shown for eligible open requests."
      backTo="/my/schedule"
      backLabel="My schedule"
    >
      {loading && <div className="admin-panel"><p className="admin-hint loading-indicator">Loading swap requests...</p></div>}
      {message && <div className="admin-panel error-panel"><p className="error-message">{message}</p></div>}
      {!loading && !message && (
        <>
          <div className="admin-panel">
            <div className="panel-header">
              <h2 className="panel-title">Open requests you can complete</h2>
            </div>
            {openData?.requests?.length ? openData.requests.map((request) => (
              <RequestSchedule
                key={request.requestId}
                request={request}
                onComplete={handleComplete}
                completing={pendingRequestId === request.requestId}
              />
            )) : <p className="admin-hint">{openData?.message || "No open requests currently match your lecture, term, and registered courses."}</p>}
          </div>

          <div className="admin-panel">
            <div className="panel-header"><h2 className="panel-title">Submitted or completed requests</h2></div>
            {submittedRequests.length ? (
              <div className="swap-request-history-list">
                {submittedRequests.map((request) => (
                  <HistoryRequestCard key={request.requestId} request={request} activeTermId={mineData.academicTerm?.id} pendingRequestId={pendingRequestId} onWithdraw={handleWithdraw} />
                ))}
              </div>
            ) : <p className="admin-hint">You have not submitted or completed any whole-schedule swap requests.</p>}
          </div>

        </>
      )}
      <Link className="secondary-button" to="/schedule/swap-groups">View eligible destination groups</Link>
    </AppPageShell>
  );
}
