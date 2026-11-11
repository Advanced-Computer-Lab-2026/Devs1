import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import {
  createSwapRequest,
  getEligibleSwapGroups,
  getMySwapRequests,
  getStudentSchedule,
} from "../api/scheduleApi";
import AppPageShell from "./AppPageShell";
import ActivityGroupLabels from "./ActivityGroupLabels";
import "./schedule.css";

// Requirement 34: Display weekly schedule for a specific group
function formatGroupSummary(group) {
  const groupNumber = Number(group?.groupNumber);
  const tutorialNumbers = [...new Set((group?.selectedGroups || [])
    .map((selection) => Number(selection?.tutorialGroupNumber))
    .filter((value) => Number.isInteger(value) && value > 0))];
  const lectureNumbers = [...new Set((group?.selectedGroups || [])
    .map((selection) => Number(selection?.lectureGroupNumber))
    .filter((value) => Number.isInteger(value) && value > 0))];

  const parts = [lectureNumbers.length === 1 ? `Lecture ${lectureNumbers[0]}` : `Lecture ${groupNumber}`];
  if (tutorialNumbers.length === 1) {
    parts.push(`Tutorial ${tutorialNumbers[0]}`);
  } else if (tutorialNumbers.length > 1) {
    parts.push(`Tutorials ${tutorialNumbers.join(", ")}`);
  }

  return parts.join(" · ");
}

function WeeklyScheduleView({ activities, title }) {
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // Group activities by day
  const activitiesByDay = {};
  dayNames.forEach((day) => {
    activitiesByDay[day] = [];
  });

  activities.forEach((activity) => {
    activitiesByDay[activity.dayName] = activitiesByDay[activity.dayName] || [];
    activitiesByDay[activity.dayName].push(activity);
  });

  // Sort activities within each day by start time
  Object.keys(activitiesByDay).forEach((day) => {
    activitiesByDay[day].sort((a, b) => a.startTime.localeCompare(b.startTime));
  });

  return (
    <div className="schedule-view">
      <h4 className="schedule-view-title">{title}</h4>
      <div className="weekly-calendar compact-calendar">
        {dayNames.map((day) => (
          <div key={day} className="calendar-day compact-day">
            <div className="day-header">
              <h5 className="day-name">{day}</h5>
            </div>

            <div className="day-activities">
              {activitiesByDay[day] && activitiesByDay[day].length > 0 ? (
                activitiesByDay[day].map((activity, idx) => (
                  <div key={idx} className="activity-slot compact-activity">
                    <div className="activity-type-badge" data-type={activity.type.toLowerCase()}>
                      {activity.type}{activity.frequency === "BIWEEKLY" ? " · BIWEEKLY" : ""}
                    </div>
                    <div className="activity-content">
                      <div className="activity-course">
                        <strong>{activity.courseCode}</strong>{activity.courseName ? ` · ${activity.courseName}` : ""}
                      </div>
                      <ActivityGroupLabels activity={activity} />
                      <div className="activity-time">
                        {activity.startTime} – {activity.endTime}
                      </div>
                      <div className="activity-room">
                        <span aria-hidden="true">📍</span> {activity.room}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="empty-day">No classes</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Requirement 34: Display eligible destination groups for whole-schedule swap
export default function EligibleSwapGroupsPage() {
  const [swapData, setSwapData] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState(new Set());
  const [currentSchedule, setCurrentSchedule] = useState(null);
  const [activeRequest, setActiveRequest] = useState(null);
  const [selectedTemplates, setSelectedTemplates] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState({ text: "", type: "" });
  const [attempt, setAttempt] = useState(0);
  const destinationOptions = useRef(null);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const swapDeadline = swapData?.academicTerm?.wholeScheduleSwapDeadline;
  const deadlinePassed = Boolean(swapDeadline && currentTime > new Date(swapDeadline).getTime());

  useEffect(() => {
    if (!swapDeadline || deadlinePassed) return undefined;
    const deadlineTime = new Date(swapDeadline).getTime();
    const timer = window.setTimeout(() => setCurrentTime(Date.now()), Math.min(Math.max(deadlineTime - Date.now() + 1, 1), 2147483647));
    return () => window.clearTimeout(timer);
  }, [swapDeadline, currentTime, deadlinePassed]);

  useEffect(() => {
    if (!deadlinePassed || !swapData) return undefined;
    let cancelled = false;
    getMySwapRequests().then(({ data }) => {
      if (!cancelled) setActiveRequest(data.requests?.find(request => request.status === "OPEN") || null);
    }).catch(error => {
      if (!cancelled) setSubmitMessage({ text: getApiErrorMessage(error, "Unable to refresh swap request status."), type: "error" });
    });
    return () => { cancelled = true; };
  }, [deadlinePassed, swapData]);

  useEffect(() => {
    let cancelled = false;

    Promise.all([getEligibleSwapGroups(), getStudentSchedule(), getMySwapRequests()])
      .then(([groupsResponse, scheduleResponse, requestsResponse]) => {
        if (cancelled) return;
        setSwapData(groupsResponse.data);
        setCurrentSchedule(scheduleResponse.data);
        setActiveRequest(requestsResponse.data.requests?.find((request) => request.status === "OPEN") || null);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load eligible swap lectures."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    let cancelled = false;
    const refreshOnFocus = () => {
      Promise.all([getEligibleSwapGroups(), getMySwapRequests()])
        .then(([groupsResponse, requestsResponse]) => {
          if (cancelled) return;
          setSwapData(groupsResponse.data);
          setActiveRequest(requestsResponse.data.requests?.find((request) => request.status === "OPEN") || null);
          setCurrentTime(Date.now());
        })
        .catch((error) => {
          if (!cancelled) setSubmitMessage({ text: getApiErrorMessage(error, "Unable to refresh the swap deadline."), type: "error" });
        });
    };
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, []);

  const toggleGroupExpanded = (groupId) => {
    const newExpanded = new Set(expandedGroups);
    if (newExpanded.has(groupId)) {
      newExpanded.delete(groupId);
    } else {
      newExpanded.add(groupId);
    }
    setExpandedGroups(newExpanded);
  };

  const toggleDesiredTemplate = (templateId) => {
    setSubmitMessage({ text: "", type: "" });
    setSelectedTemplates((current) => current.includes(templateId)
      ? current.filter((id) => id !== templateId)
      : [...current, templateId]);
  };

  const submitRequest = async () => {
    if (submitting || activeRequest) return;
    if (swapDeadline && Date.now() > new Date(swapDeadline).getTime()) {
      setCurrentTime(Date.now());
      setSubmitMessage({ text: "The academic term's swap deadline has passed. You can no longer submit a swap request.", type: "error" });
      return;
    }
    if (!selectedTemplates.length) {
      setSubmitMessage({ text: "Select at least one destination lecture before submitting your swap request.", type: "error" });
      destinationOptions.current?.querySelector("input")?.focus();
      return;
    }
    setSubmitting(true);
    setSubmitMessage({ text: "", type: "" });
    try {
      const selectedLabels = swapData.eligibleGroups
        .filter((group) => selectedTemplates.includes(group.templateId))
        .map(formatGroupSummary);
      const response = await createSwapRequest(selectedTemplates);
      setSubmitMessage({ text: `Swap request submitted for ${selectedLabels.join("; ")}.`, type: "success" });
      setSelectedTemplates([]);
      setActiveRequest(response.data);
    } catch (error) {
      setCurrentTime(Date.now());
      setSubmitMessage({ text: getApiErrorMessage(error, "Unable to submit the swap request."), type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Swap options"
        backTo="/my/schedule"
        backLabel="My schedule"
      >
        <div className="admin-panel">
          <p className="admin-hint loading-indicator" role="status">Loading eligible destination schedules...</p>
        </div>
      </AppPageShell>
    );
  }

  if (message) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Swap options"
        backTo="/my/schedule"
        backLabel="My schedule"
      >
        <div className="admin-panel error-panel">
          <p className="error-message" role="alert">{message}</p>
          <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
        </div>
      </AppPageShell>
    );
  }

  if (!swapData) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Swap options"
        backTo="/my/schedule"
        backLabel="My schedule"
      >
        <div className="admin-panel">
          <p className="admin-hint">Unable to load swap information.</p>
        </div>
      </AppPageShell>
    );
  }

  const hasEligibleGroups = Array.isArray(swapData.eligibleGroups) && swapData.eligibleGroups.length > 0;
  const showDestinationSelection = hasEligibleGroups;

  return (
    <AppPageShell
      eyebrow="SCHEDULE SWAP"
      title="Eligible destination schedules"
      backTo="/my/schedule"
      backLabel="My schedule"
      actions={<Link className="secondary-button" to="/schedule/swap-requests">Swap requests</Link>}
    >
      {/* Current Schedule Info */}
      {swapData.currentGroupNumber && (
        <div className="admin-panel info-panel">
          <div className="info-header">
            <h3 className="panel-title">Your Current Schedule</h3>
          </div>
          <div className="info-content">
            <div className="info-item">
              <span className="info-label">Current group</span>
              <span className="info-value">{formatGroupSummary({
                groupNumber: swapData.currentGroupNumber,
                selectedGroups: currentSchedule?.courses || [],
              })}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Schedule Type</span>
              <span className="info-value">{swapData.currentScheduleType === "STANDARD" ? "Standard schedule" : swapData.currentScheduleType === "ADVISING" ? "Advising schedule" : "Not assigned"}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Courses</span>
              <span className="info-value">{swapData.studentCourseCodeSet.join(", ") || "—"}</span>
            </div>
          </div>
          {currentSchedule?.weeklyActivities?.length > 0 && (
            <details className="request-row-details"><summary>Current weekly schedule</summary>
              <WeeklyScheduleView activities={currentSchedule.weeklyActivities} title="Complete current schedule (used for the request)" />
            </details>
          )}
        </div>
      )}

      {showDestinationSelection && (
        <div className="admin-panel">
          <div className="panel-header">
            <h2 className="panel-title">Submit a whole-schedule swap request</h2>
            <span className="section-meta">Select one or more destination groups</span>
          </div>
          {activeRequest && !deadlinePassed ? (
            <p className="admin-hint" role="status">
              You already have an open request for {(activeRequest.desiredOptionLabels?.length ? activeRequest.desiredOptionLabels : activeRequest.desiredGroupNumbers.map((group) => `Lecture ${group}`)).join("; ")}. <Link to="/schedule/swap-requests">View or withdraw it</Link>.
            </p>
          ) : (
            <>
              <div className="swap-destination-options" ref={destinationOptions}>
                {swapData.eligibleGroups
                  .slice()
                  .sort((a, b) => Number(a.groupNumber) - Number(b.groupNumber))
                  .map((group) => {
                    const templateId = group.templateId;
                    return (
                      <label className="swap-destination-option" key={templateId}>
                        <input
                          type="checkbox"
                          checked={selectedTemplates.includes(templateId)}
                          disabled={submitting}
                          onChange={() => toggleDesiredTemplate(templateId)}
                        />
                        <span>{formatGroupSummary(group)}</span>
                      </label>
                    );
                  })}
              </div>
              <button className="primary-button" type="button" onClick={submitRequest} disabled={submitting || deadlinePassed}>
                {submitting ? "Submitting..." : "Submit swap request"}
              </button>
              {deadlinePassed && <p className="admin-hint" role="status">The academic term’s swap deadline has passed. You can no longer submit a swap request.</p>}
            </>
          )}
          {submitMessage.text && <p className={`feedback feedback-${submitMessage.type}`} role={submitMessage.type === "error" ? "alert" : "status"}>{submitMessage.text}</p>}
          <p className="admin-hint">Your current schedule is taken from your processed record and cannot be edited. Requests expire at the academic term’s swap deadline.</p>
        </div>
      )}

      {/* Eligible Groups */}
      {hasEligibleGroups ? (
        <div className="admin-panel swap-groups-panel">
          <div className="panel-header">
            <h2 className="panel-title">Available groups for Swap</h2>
            <span className="section-meta">
              {swapData.eligibleGroups.length} group option{swapData.eligibleGroups.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="swap-groups-list">
            {swapData.eligibleGroups.map((group) => {
              const groupId = group.templateId || `${group.groupNumber}-${JSON.stringify(group.selectedGroups || [])}`;
              return (
              <div key={groupId} className="swap-group-card">
                <button
                  className="group-card-header"
                  onClick={() => toggleGroupExpanded(groupId)}
                  type="button"
                  aria-expanded={expandedGroups.has(groupId)}
                  aria-controls={`swap-group-${encodeURIComponent(groupId)}`}
                >
                  <div className="group-header-content">
                    <div className="group-info">
                      <h4 className="group-name">{formatGroupSummary(group)}</h4>
                      <p className="group-meta">
                        {group.coursesCount} course{group.coursesCount === 1 ? "" : "s"}
                        {group.registeredCreditHours > 0 && ` · ${group.registeredCreditHours} credit hours`}
                      </p>
                      {group.selectedGroups?.length > 0 && (
                        <p className="group-meta">
                          {group.selectedGroups.map((selection) =>
                            `${selection.courseCode}: L${selection.lectureGroupNumber ?? "—"} T${selection.tutorialGroupNumber ?? "—"}`
                          ).join(" · ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="group-toggle">
                    <span className="toggle-icon" data-expanded={expandedGroups.has(groupId)}>
                      ⌄
                    </span>
                  </div>
                </button>

                  <div className="group-card-content" id={`swap-group-${encodeURIComponent(groupId)}`} hidden={!expandedGroups.has(groupId)}>
                    {expandedGroups.has(groupId) ? <WeeklyScheduleView
                      activities={group.weeklyActivities}
                      title="Weekly Schedule"
                    /> : null}
                  </div>
              </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="admin-panel empty-state">
          <div className="empty-state-content">
            <h3 className="empty-state-title">No Eligible Lectures</h3>
            <p className="empty-state-description">
              {swapData.message || "No standard schedule lectures match your current course set."}
            </p>
            <p className="empty-state-hint">
              No eligible swap destinations are available for your current schedule. Eligible lectures must have the exact same courses as your current schedule.
            </p>
          </div>
        </div>
      )}
    </AppPageShell>
  );
}
