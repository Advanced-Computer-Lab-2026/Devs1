import { useState, useEffect } from "react";
import { useLocation, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import {
  getSchedulingPreferences,
  submitSchedulingPreferences,
} from "../api/advisingApi";
import AppPageShell from "./AppPageShell";
import StudentWorkflow from "./StudentWorkflow";
import { formatDateTime, seasonLabel } from "./advisingFormat";
import "./schedulingPreferences.css";

const PREFERENCE_TYPE_OPTIONS = [
  { value: "PREFERRED_DAY", label: "Preferred day" },
  { value: "AVOIDED_DAY", label: "Day to avoid" },
  { value: "DESIRED_DAY_OFF", label: "Desired day off" },
  { value: "PREFERRED_TIME_RANGE", label: "Preferred time range" },
  { value: "AVOIDED_TIME_RANGE", label: "Time range to avoid" },
  { value: "PREFERRED_GROUP", label: "Preferred group" },
];

const DAYS_OF_WEEK = [
  { value: "SUNDAY", label: "Sunday" },
  { value: "MONDAY", label: "Monday" },
  { value: "TUESDAY", label: "Tuesday" },
  { value: "WEDNESDAY", label: "Wednesday" },
  { value: "THURSDAY", label: "Thursday" },
  { value: "FRIDAY", label: "Friday" },
  { value: "SATURDAY", label: "Saturday" },
];

const TIME_SLOT_PRESETS = [
  { label: "Slot 1 (08:30 – 10:00)", start: "08:30", end: "10:00" },
  { label: "Slot 2 (10:15 – 11:45)", start: "10:15", end: "11:45" },
  { label: "Slot 3 (12:00 – 13:30)", start: "12:00", end: "13:30" },
  { label: "Slot 4 (13:45 – 15:15)", start: "13:45", end: "15:15" },
  { label: "Slot 5 (15:30 – 17:00)", start: "15:30", end: "17:00" },
  { label: "Morning (08:30 – 12:00)", start: "08:30", end: "12:00" },
  { label: "Afternoon (12:00 – 17:00)", start: "12:00", end: "17:00" },
];

const getInitialValueForType = (type) => {
  if (type === "PREFERRED_DAY" || type === "AVOIDED_DAY" || type === "DESIRED_DAY_OFF") {
    return "SUNDAY";
  }
  if (type === "PREFERRED_TIME_RANGE" || type === "AVOIDED_TIME_RANGE") {
    return { start: "08:30", end: "13:30" };
  }
  if (type === "PREFERRED_GROUP") {
    return { courseCode: "", componentType: "LECTURE", groupNumber: 1 };
  }
  return "";
};

export default function SchedulingPreferencesPage() {
  const { studentId } = useParams();
  return <SchedulingPreferencesForm key={studentId || "me"} studentId={studentId} />;
}

function SchedulingPreferencesForm({ studentId }) {
  const location = useLocation();

  const [preferences, setPreferences] = useState([]);
  const [note, setNote] = useState("");
  const [term, setTerm] = useState(null);
  const [studentInfo, setStudentInfo] = useState(null);
  const [advisingDeadline, setAdvisingDeadline] = useState(null);
  const [isDeadlineOpen, setIsDeadlineOpen] = useState(true);
  const [lastSubmittedAt, setLastSubmittedAt] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const backTo = studentId
    ? `/advising/students/${studentId}`
    : "/home";
  const backLabel = studentId ? "Advising details" : "Home";

  useEffect(() => {
    let cancelled = false;

    getSchedulingPreferences(studentId)
      .then((response) => {
        if (cancelled) return;
        const data = response.data;
        setPreferences(
          (data.preferences || []).map((p, idx) => ({
            ...p,
            priority: idx + 1,
          }))
        );
        setNote(data.note || "");
        setTerm(data.academicTerm || null);
        setStudentInfo({
          studentGucId: data.studentGucId,
          studentName: data.studentName,
        });
        setAdvisingDeadline(data.advisingDeadline);
        setIsDeadlineOpen(Boolean(data.isDeadlineOpen));
        setLastSubmittedAt(data.lastSubmittedAt);
        setLastUpdatedAt(data.lastUpdatedAt);
      })
      .catch((error) => {
        if (cancelled) return;
        setMessage(getApiErrorMessage(error, "Unable to load scheduling preferences."));
        setMessageType("error");
        setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId, attempt]);

  const handleAddPreference = () => {
    const newPriority = preferences.length + 1;
    setPreferences([
      ...preferences,
      {
        type: "PREFERRED_DAY",
        value: getInitialValueForType("PREFERRED_DAY"),
        priority: newPriority,
      },
    ]);
    setMessage("");
  };

  const handleRemovePreference = (index) => {
    const updated = preferences
      .filter((_, i) => i !== index)
      .map((p, idx) => ({ ...p, priority: idx + 1 }));
    setPreferences(updated);
    setMessage("");
  };

  const handleTypeChange = (index, newType) => {
    const updated = [...preferences];
    updated[index] = {
      ...updated[index],
      type: newType,
      value: getInitialValueForType(newType),
    };
    setPreferences(updated);
  };

  const handleValueChange = (index, newValue) => {
    const updated = [...preferences];
    updated[index] = {
      ...updated[index],
      value: newValue,
    };
    setPreferences(updated);
  };

  const handleMovePriority = (index, direction) => {
    if (direction === "up" && index > 0) {
      const updated = [...preferences];
      const temp = updated[index];
      updated[index] = updated[index - 1];
      updated[index - 1] = temp;
      setPreferences(updated.map((p, idx) => ({ ...p, priority: idx + 1 })));
    } else if (direction === "down" && index < preferences.length - 1) {
      const updated = [...preferences];
      const temp = updated[index];
      updated[index] = updated[index + 1];
      updated[index + 1] = temp;
      setPreferences(updated.map((p, idx) => ({ ...p, priority: idx + 1 })));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || !isDeadlineOpen || loadFailed) return;
    setMessage("");

    // Validate that every preference has a valid value
    for (let i = 0; i < preferences.length; i++) {
      const pref = preferences[i];
      if (pref.value === undefined || pref.value === null || pref.value === "") {
        setMessage(`Please enter a value for preference #${i + 1}.`);
        setMessageType("error");
        return;
      }
      if (typeof pref.value === "object" && pref.type === "PREFERRED_GROUP") {
        if (!pref.value.courseCode || !pref.value.courseCode.trim()) {
          setMessage(`Please specify a course code for preference #${i + 1}.`);
          setMessageType("error");
          return;
        }
      }
    }

    setSaving(true);
    try {
      const response = await submitSchedulingPreferences(preferences, note, studentId);
      setPreferences(
        (response.data.preferences || []).map((p, idx) => ({
          ...p,
          priority: idx + 1,
        }))
      );
      setNote(response.data.note || "");
      setLastSubmittedAt(response.data.lastSubmittedAt);
      setLastUpdatedAt(response.data.lastUpdatedAt);
      setMessage("Scheduling preferences saved successfully.");
      setMessageType("success");
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to save scheduling preferences."));
      setMessageType("error");
    } finally {
      setSaving(false);
    }
  };

  const renderValueInput = (pref, index) => {
    const isDayType =
      pref.type === "PREFERRED_DAY" ||
      pref.type === "AVOIDED_DAY" ||
      pref.type === "DESIRED_DAY_OFF";

    const isTimeRangeType =
      pref.type === "PREFERRED_TIME_RANGE" ||
      pref.type === "AVOIDED_TIME_RANGE";

    const isGroupType = pref.type === "PREFERRED_GROUP";

    if (isDayType) {
      const selectedDay = typeof pref.value === "string" ? pref.value.toUpperCase() : "SUNDAY";
      return (
        <select
          id={`pref-val-${index}`}
          className="pref-input"
          value={selectedDay}
          onChange={(e) => handleValueChange(index, e.target.value)}
          disabled={!isDeadlineOpen}
        >
          {DAYS_OF_WEEK.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      );
    }

    if (isTimeRangeType) {
      const start = typeof pref.value === "object" ? pref.value.start || "08:30" : "08:30";
      const end = typeof pref.value === "object" ? pref.value.end || "13:30" : "13:30";

      return (
        <div className="time-range-fields">
          <div className="time-input-wrap">
            <span className="time-sub-label">From</span>
            <input
              type="time"
              className="pref-input time-picker"
              value={start}
              onChange={(e) =>
                handleValueChange(index, {
                  ...(typeof pref.value === "object" ? pref.value : {}),
                  start: e.target.value,
                  end,
                })
              }
              disabled={!isDeadlineOpen}
            />
          </div>
          <div className="time-input-wrap">
            <span className="time-sub-label">To</span>
            <input
              type="time"
              className="pref-input time-picker"
              value={end}
              onChange={(e) =>
                handleValueChange(index, {
                  ...(typeof pref.value === "object" ? pref.value : {}),
                  start,
                  end: e.target.value,
                })
              }
              disabled={!isDeadlineOpen}
            />
          </div>
          <select
            className="pref-input time-presets-select"
            defaultValue=""
            onChange={(e) => {
              const preset = TIME_SLOT_PRESETS.find((p) => p.label === e.target.value);
              if (preset) {
                handleValueChange(index, { start: preset.start, end: preset.end });
              }
            }}
            disabled={!isDeadlineOpen}
            aria-label="Preset time slots"
          >
            <option value="" disabled>
              Select preset slot...
            </option>
            {TIME_SLOT_PRESETS.map((slot) => (
              <option key={slot.label} value={slot.label}>
                {slot.label}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (isGroupType) {
      const groupVal = typeof pref.value === "object" ? pref.value : {};
      const courseCode = groupVal.courseCode || (typeof pref.value === "string" ? pref.value : "");
      const componentType = groupVal.componentType || "LECTURE";
      const groupNumber = groupVal.groupNumber || 1;

      return (
        <div className="group-fields-wrap">
          <input
            type="text"
            className="pref-input group-code-input"
            placeholder="Course (e.g. CSEN 701)"
            value={courseCode}
            onChange={(e) =>
              handleValueChange(index, {
                ...groupVal,
                courseCode: e.target.value.toUpperCase(),
                componentType,
                groupNumber,
              })
            }
            disabled={!isDeadlineOpen}
          />
          <select
            className="pref-input group-type-select"
            value={componentType}
            onChange={(e) =>
              handleValueChange(index, {
                ...groupVal,
                courseCode,
                componentType: e.target.value,
                groupNumber,
              })
            }
            disabled={!isDeadlineOpen}
          >
            <option value="LECTURE">Lecture</option>
            <option value="TUTORIAL">Tutorial</option>
            <option value="LAB">Lab</option>
          </select>
          <div className="group-number-wrap">
            <span className="time-sub-label">Group #</span>
            <input
              type="number"
              min="1"
              max="99"
              className="pref-input group-num-input"
              value={groupNumber}
              onChange={(e) =>
                handleValueChange(index, {
                  ...groupVal,
                  courseCode,
                  componentType,
                  groupNumber: Math.max(1, parseInt(e.target.value) || 1),
                })
              }
              disabled={!isDeadlineOpen}
            />
          </div>
        </div>
      );
    }

    return (
      <input
        id={`pref-val-${index}`}
        type="text"
        className="pref-input"
        value={typeof pref.value === "string" ? pref.value : JSON.stringify(pref.value)}
        onChange={(e) => handleValueChange(index, e.target.value)}
        placeholder="Enter preference details..."
        disabled={!isDeadlineOpen}
      />
    );
  };

  const studentHeading = studentInfo
    ? `${studentInfo.studentName} (${studentInfo.studentGucId})`
    : "";

  return (
    <AppPageShell
      eyebrow={studentId ? `SCHEDULING PREFERENCES · ${studentId}` : "SCHEDULING PREFERENCES"}
      title={studentId ? `${studentHeading}'s preferences` : "Scheduling preferences"}
      description="Share the days, times and groups that work for you. Rank your preferences before saving them for your advisor."
      backTo={backTo}
      backLabel={backLabel}
      backState={location.state}
    >
      {message ? (
        <p className={`feedback feedback-${messageType}`} role={messageType === "error" ? "alert" : "status"}>
          {message}
        </p>
      ) : null}

      {loading ? (
        <div className="admin-panel">
          <p className="admin-hint loading-indicator">Loading scheduling preferences...</p>
        </div>
      ) : loadFailed ? (
        <section className="admin-panel"><p className="admin-hint">Your preferences could not be loaded. Try again before making changes.</p><button className="secondary-button" type="button" onClick={() => { setLoading(true); setLoadFailed(false); setMessage(""); setAttempt((value) => value + 1); }}>Try again</button></section>
      ) : (
        <>
          {!studentId ? <StudentWorkflow compact journey={{
            current: lastSubmittedAt ? 2 : preferences.length ? 1 : 0,
            message: "Choose what matters to you, put it in priority order, then save. You can update your preferences until the deadline.",
            steps: [
              { title: "Choose preferences", description: "Add preferred days, times or course groups.", to: "#preferences-list", action: "Preferences" },
              { title: "Set priorities", description: "Use the arrows to put your most important preference first.", to: "#preferences-list", action: "Priorities" },
              { title: "Save for your advisor", description: lastSubmittedAt ? "Your previous submission is saved. Save again after making changes." : "Add an optional note and save your choices.", to: "#preferences-submit", action: "Save section" },
            ],
          }} /> : null}
          {/* Term and Deadline Overview Panel */}
          <section className="admin-panel">
            <div className="detail-header summary-grid">
              <div>
                <p className="detail-label">Academic Term</p>
                <p className="detail-value">
                  {term ? `${seasonLabel(term.season)} ${term.academicYear}` : "Current Term"}
                </p>
                <p className="detail-sub">Term being scheduled</p>
              </div>

              <div>
                <p className="detail-label">Advising Deadline</p>
                <p className="detail-value">
                  {advisingDeadline ? formatDateTime(advisingDeadline) : "Not set"}
                </p>
                <p className="detail-sub">
                  {isDeadlineOpen ? (
                    <span className="deadline-open-tag">Open for submissions</span>
                  ) : (
                    <span className="deadline-passed-tag">Deadline passed</span>
                  )}
                </p>
              </div>

              <div>
                <p className="detail-label">Preferences Count</p>
                <p className="detail-value">{preferences.length} ranked</p>
                <p className="detail-sub">Priority 1 = Highest</p>
              </div>

              <div>
                <p className="detail-label">Submission Status</p>
                <p className="detail-value">
                  {lastSubmittedAt ? "Submitted" : "Not yet submitted"}
                </p>
                <p className="detail-sub">
                  {lastSubmittedAt ? `Updated ${formatDateTime(lastUpdatedAt || lastSubmittedAt)}` : "Awaiting your input"}
                </p>
              </div>
            </div>
          </section>

          {/* Critical Advisory Notice Requirement Banner */}
          <details className="workspace-disclosure">
            <summary>How your preferences are considered <span>Preferences guide your advisor and are not guaranteed</span></summary>
            <div className="preference-policy-copy">
            <p className="pref-advisory-text">
              Preferences are considered by your academic advisor when preparing draft timetables.{" "}
              <strong>Preferences are not guaranteed</strong> and cannot override mandatory courses, prerequisites,
              published offerings, group capacity, timetable-clash rules, credit-hour limits, or approved extra-hour rules.
            </p>
            </div>
          </details>

          {!isDeadlineOpen && (
            <div className="admin-panel deadline-locked-panel">
              <p className="deadline-locked-text">
                <strong>Advising deadline has passed.</strong> Scheduling preferences for this term are locked
                and cannot be modified. You may review your submitted preferences below.
              </p>
            </div>
          )}

          {/* Preferences Form */}
          <form onSubmit={handleSubmit} className="preferences-form">
            <fieldset className="preference-form-fields" disabled={saving || !isDeadlineOpen}>
            <legend className="visually-hidden">Scheduling preferences and advisor note</legend>
            <section className="admin-panel" aria-labelledby="prefs-heading" id="preferences-list">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title" id="prefs-heading">
                    Ranked Preferences
                  </h2>
                  <p className="section-meta">
                    Rank your preferences by priority. Your top priority (Rank 1) will be given highest precedence by your advisor.
                  </p>
                </div>
                {isDeadlineOpen && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleAddPreference}
                  >
                    + Add preference
                  </button>
                )}
              </div>

              {preferences.length === 0 ? (
                <div className="empty-prefs-box">
                  <p className="admin-hint">
                    No scheduling preferences added yet. Click <strong>“+ Add preference”</strong> to add preferred days, times, or groups.
                  </p>
                </div>
              ) : (
                <div className="prefs-items-list">
                  {preferences.map((pref, index) => (
                    <div key={index} className="pref-card-row">
                      <div className="pref-rank-badge">
                        <span className="rank-num">#{pref.priority}</span>
                        <span className="rank-label">{index === 0 ? "Top priority" : `Rank ${pref.priority}`}</span>
                      </div>

                      <div className="pref-card-body">
                        <div className="pref-field-group">
                          <label htmlFor={`pref-type-${index}`} className="pref-field-label">
                            Preference Type
                          </label>
                          <select
                            id={`pref-type-${index}`}
                            className="pref-input pref-type-select"
                            value={pref.type}
                            onChange={(e) => handleTypeChange(index, e.target.value)}
                            disabled={!isDeadlineOpen}
                          >
                            {PREFERENCE_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="pref-field-group pref-value-field-group">
                          <label htmlFor={`pref-val-${index}`} className="pref-field-label">
                            Preference Details
                          </label>
                          {renderValueInput(pref, index)}
                        </div>
                      </div>

                      {isDeadlineOpen && (
                        <div className="pref-row-actions">
                          <button
                            type="button"
                            className="reorder-btn"
                            onClick={() => handleMovePriority(index, "up")}
                            disabled={index === 0}
                            title="Move up in priority"
                            aria-label={`Move preference ${index + 1} up`}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="reorder-btn"
                            onClick={() => handleMovePriority(index, "down")}
                            disabled={index === preferences.length - 1}
                            title="Move down in priority"
                            aria-label={`Move preference ${index + 1} down`}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="remove-pref-btn"
                            onClick={() => handleRemovePreference(index)}
                            title="Remove this preference"
                            aria-label={`Remove preference ${index + 1}`}
                          >
                            ✕
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Optional Note Section */}
            <section className="admin-panel" aria-labelledby="note-heading">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title" id="note-heading">
                    Optional Note to Advisor
                  </h2>
                  <p className="section-meta">
                    Provide any additional context or circumstances (e.g. work commitments, travel time) to help your advisor plan your timetable.
                  </p>
                </div>
              </div>
              <label className="visually-hidden" htmlFor="preference-advisor-note">Optional note to your advisor</label>
              <textarea
                id="preference-advisor-note"
                className="pref-note-textarea"
                rows={4}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. I work part-time on Thursdays, so a day off then would help most..."
                disabled={!isDeadlineOpen}
                maxLength={1000}
              />
              <span className="char-count-meta">{note.length} / 1000 characters</span>
            </section>

            {/* Submit Action */}
            {isDeadlineOpen && (
              <div className="pref-form-bottom-actions" id="preferences-submit">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={saving}
                >
                  {saving ? "Saving preferences..." : "Save scheduling preferences"} <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
            {!isDeadlineOpen ? <p className="admin-hint" id="preferences-submit">Saved preferences are read-only after the advising deadline.</p> : null}
            </fieldset>
          </form>
        </>
      )}
    </AppPageShell>
  );
}
