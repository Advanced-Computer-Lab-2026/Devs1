import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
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
                  <div className="activity-time">{activity.startTime} – {activity.endTime}</div>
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
  return (
    <div className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Current group {request.currentGroupNumber}</h3>
        <span className="section-meta">Desired groups: {request.desiredGroupNumbers.join(", ")}</span>
      </div>
      <details className="request-row-details"><summary>Schedule details</summary>
        <CompactSchedule schedule={request.schedule} />
      </details>
      <button className="primary-button" type="button" onClick={() => onComplete(request.requestId)} disabled={completing}>
        {completing ? "Completing..." : `Complete swap into group ${request.currentGroupNumber}`}
      </button>
    </div>
  );
}

export default function SwapRequestsPage() {
  const [openData, setOpenData] = useState(null);
  const [mineData, setMineData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackType, setFeedbackType] = useState("success");
  const [pendingRequestId, setPendingRequestId] = useState(null);
  const [attempt, setAttempt] = useState(0);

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
  }, [attempt]);

  const handleComplete = async (requestId) => {
    setPendingRequestId(requestId);
    setFeedback("");
    try {
      const response = await completeSwapRequest(requestId);
      setFeedback(`Swap completed. Your schedule is now in group ${response.data.yourNewGroupNumber}.`);
      setFeedbackType("success");
      await refreshRequests();
    } catch (error) {
      setFeedback(getApiErrorMessage(error, "Unable to complete this swap."));
      setFeedbackType("error");
      await refreshRequests().catch(() => {});
    } finally {
      setPendingRequestId(null);
    }
  };

  const handleWithdraw = async (requestId) => {
    setPendingRequestId(requestId);
    setFeedback("");
    try {
      await withdrawSwapRequest(requestId);
      setFeedback("Your swap request was withdrawn.");
      setFeedbackType("success");
      await refreshRequests();
    } catch (error) {
      setFeedback(getApiErrorMessage(error, "Unable to withdraw this request."));
      setFeedbackType("error");
      await refreshRequests().catch(() => {});
    } finally {
      setPendingRequestId(null);
    }
  };

  return (
    <AppPageShell
      eyebrow="SCHEDULE SWAP"
      title="Swap requests"
      description="Review requests you may complete and track requests you submitted. Student identities are not shown for eligible open requests."
      backTo="/schedule/swap-groups"
      backLabel="Swap options"
    >
      {loading && <div className="admin-panel"><p className="admin-hint loading-indicator" role="status">Loading swap requests...</p></div>}
      {message && <div className="admin-panel error-panel"><p className="error-message" role="alert">{message}</p>
        <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
      </div>}
      {feedback && <p className={`feedback feedback-${feedbackType}`} role={feedbackType === "error" ? "alert" : "status"}>{feedback}</p>}
      {!loading && !message && (
        <>
          <div className="admin-panel">
            <div className="panel-header">
              <h2 className="panel-title">Open requests you can complete</h2>
              {openData?.currentGroupNumber && <span className="section-meta">Your current group: {openData.currentGroupNumber}</span>}
            </div>
            {openData?.requests?.length ? openData.requests.map((request) => (
              <RequestSchedule
                key={request.requestId}
                request={request}
                onComplete={handleComplete}
                completing={pendingRequestId === request.requestId}
              />
            )) : <p className="admin-hint">{openData?.message || "No open requests currently match your group, term, and registered courses."}</p>}
          </div>

          <div className="admin-panel">
            <div className="panel-header"><h2 className="panel-title">My submitted requests</h2></div>
            {mineData?.requests?.length ? mineData.requests.map((request) => (
              <div key={request.requestId} className="swap-request-history">
                <div className="panel-header">
                  <h3 className="panel-title">Group {request.currentGroupNumber} → {request.desiredGroupNumbers.join(", ")}</h3>
                  <span className="status-badge" data-status={request.status.toLowerCase()}>{request.status}</span>
                </div>
                <p className="admin-hint">{request.completedByMe ? "You accepted this request." : "You submitted this request."}</p>
                {request.myResultingGroupNumber && <p className="admin-hint">Your group after completion: {request.myResultingGroupNumber}</p>}
                <p className="admin-hint">Term: {request.academicTerm ? `${request.academicTerm.academicYear} · ${request.academicTerm.season}` : "Term unavailable"}</p>
                <p className="admin-hint">Submitted {new Date(request.submittedAt).toLocaleString()}</p>
                {request.schedule && <details className="request-row-details"><summary>Schedule details</summary><CompactSchedule schedule={request.schedule} /></details>}
                {request.submittedByMe && request.status === "OPEN" && request.academicTerm?.id === mineData.academicTerm?.id && (
                  <button className="secondary-button" type="button" onClick={() => handleWithdraw(request.requestId)} disabled={pendingRequestId === request.requestId}>
                    {pendingRequestId === request.requestId ? "Withdrawing..." : "Withdraw request"}
                  </button>
                )}
              </div>
            )) : <p className="admin-hint">You have not submitted a whole-schedule swap request for this term.</p>}
          </div>
        </>
      )}
      <Link className="secondary-button" to="/schedule/swap-groups">Choose destination groups</Link>
    </AppPageShell>
  );
}
