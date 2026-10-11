import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getEligibleSwapGroups } from "../api/scheduleApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import "./schedule.css";

// Requirement 34: Display weekly schedule for a specific group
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
                        <strong>{activity.courseCode}</strong>
                      </div>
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
  const navigate = useNavigate();
  const { user } = useAuth();

  const [swapData, setSwapData] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState(new Set());

  useEffect(() => {
    let cancelled = false;

    getEligibleSwapGroups()
      .then((response) => {
        if (!cancelled) {
          setSwapData(response.data);
          setLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(getApiErrorMessage(error, "Unable to load eligible swap groups."));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const toggleGroupExpanded = (groupNumber) => {
    const newExpanded = new Set(expandedGroups);
    if (newExpanded.has(groupNumber)) {
      newExpanded.delete(groupNumber);
    } else {
      newExpanded.add(groupNumber);
    }
    setExpandedGroups(newExpanded);
  };

  if (loading) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Swap options"
        backTo="/home"
        backLabel="Home"
      >
        <div className="admin-panel">
          <p className="admin-hint loading-indicator">Loading eligible swap groups...</p>
        </div>
      </AppPageShell>
    );
  }

  if (message) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Swap options"
        backTo="/home"
        backLabel="Home"
      >
        <div className="admin-panel error-panel">
          <p className="error-message">{message}</p>
        </div>
      </AppPageShell>
    );
  }

  if (!swapData) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Swap options"
        backTo="/home"
        backLabel="Home"
      >
        <div className="admin-panel">
          <p className="admin-hint">Unable to load swap information.</p>
        </div>
      </AppPageShell>
    );
  }

  const hasEligibleGroups = swapData.eligibleGroups && swapData.eligibleGroups.length > 0;

  return (
    <AppPageShell
      eyebrow="SCHEDULE SWAP"
      title="Eligible destination groups"
      backTo="/home"
      backLabel="Home"
    >
      {/* Current Schedule Info */}
      {swapData.currentGroupNumber && (
        <div className="admin-panel info-panel">
          <div className="info-header">
            <h3 className="panel-title">Your Current Schedule</h3>
          </div>
          <div className="info-content">
            <div className="info-item">
              <span className="info-label">Current Group</span>
              <span className="info-value">Group {swapData.currentGroupNumber}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Schedule Type</span>
              <span className="info-value">{swapData.currentScheduleType || "Not assigned"}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Courses</span>
              <span className="info-value">{swapData.studentCourseCodeSet.join(", ") || "—"}</span>
            </div>
          </div>
        </div>
      )}

      {/* Eligible Groups */}
      {hasEligibleGroups ? (
        <div className="admin-panel swap-groups-panel">
          <div className="panel-header">
            <h2 className="panel-title">Available Groups for Swap</h2>
            <span className="section-meta">
              {swapData.eligibleGroups.length} group{swapData.eligibleGroups.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="swap-groups-list">
            {swapData.eligibleGroups.map((group) => (
              <div key={group.groupNumber} className="swap-group-card">
                <button
                  className="group-card-header"
                  onClick={() => toggleGroupExpanded(group.groupNumber)}
                  type="button"
                >
                  <div className="group-header-content">
                    <div className="group-number-badge">
                      <span className="badge-label">Group</span>
                      <span className="badge-value">{group.groupNumber}</span>
                    </div>
                    <div className="group-info">
                      <h4 className="group-name">Study Group {group.studyGroup}</h4>
                      <p className="group-meta">
                        {group.coursesCount} course{group.coursesCount === 1 ? "" : "s"}
                        {group.registeredCreditHours > 0 && ` · ${group.registeredCreditHours} credit hours`}
                      </p>
                    </div>
                  </div>
                  <div className="group-toggle">
                    <span className="toggle-icon" data-expanded={expandedGroups.has(group.groupNumber)}>
                      ⌄
                    </span>
                  </div>
                </button>

                {expandedGroups.has(group.groupNumber) && (
                  <div className="group-card-content">
                    <WeeklyScheduleView
                      activities={group.weeklyActivities}
                      title="Weekly Schedule"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="admin-panel empty-state">
          <div className="empty-state-content">
            <h3 className="empty-state-title">No Eligible Groups</h3>
            <p className="empty-state-description">
              {swapData.message || "No standard schedule groups match your current course set."}
            </p>
            <p className="empty-state-hint">
              Eligible groups must have the exact same courses as your current schedule.
            </p>
          </div>
        </div>
      )}
    </AppPageShell>
  );
}
