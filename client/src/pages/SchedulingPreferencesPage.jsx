import StudentDataSkeleton from "../components/StudentDataSkeleton";
import { SkeletonLine } from "../components/ContentSkeleton";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import HistoryBackLink from "../components/HistoryBackLink";
import { useAuth } from "../context/useAuth";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { formatTime } from "../utils/timeFormat";
import {
  getSchedulingPreferences,
  submitSchedulingPreferences,
} from "../api/advisingApi";

import { formatDateTime, seasonLabel } from "./advisingFormat";
import "./courseOffering.css";
import "./advising.css";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./directoryScrollbar.css";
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
  { label: "Slot 1 (8:30 AM – 10:00 AM)", start: "08:30", end: "10:00" },
  { label: "Slot 2 (10:15 AM – 11:45 AM)", start: "10:15", end: "11:45" },
  { label: "Slot 3 (12:00 PM – 1:30 PM)", start: "12:00", end: "13:30" },
  { label: "Slot 4 (1:45 PM – 3:15 PM)", start: "13:45", end: "15:15" },
  { label: "Slot 5 (3:30 PM – 5:00 PM)", start: "15:30", end: "17:00" },
  { label: "Morning (8:30 AM – 12:00 PM)", start: "08:30", end: "12:00" },
  { label: "Afternoon (12:00 PM – 5:00 PM)", start: "12:00", end: "17:00" },
];

const WHOLE_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const WHOLE_TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, index) => {
  const totalMinutes = index * 15;
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  const value = `${hours}:${minutes}`;
  return { value, label: formatTime(value) };
});

const getWholeTimeOptions = (currentValue) => {
  if (!WHOLE_TIME_PATTERN.test(currentValue || "")) return WHOLE_TIME_OPTIONS;
  if (WHOLE_TIME_OPTIONS.some((option) => option.value === currentValue)) return WHOLE_TIME_OPTIONS;
  return [...WHOLE_TIME_OPTIONS, { value: currentValue, label: formatTime(currentValue) }]
    .sort((left, right) => left.value.localeCompare(right.value));
};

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
  const { user } = useAuth();
  const showStudentIsland = useAdvisorNavigation()?.enabled && user?.role === "STUDENT" && user.studentType === "ADVISING";

  const [preferences, setPreferences] = useState([]);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const preferenceKey = useRef(0);
  const preferenceRows = useRef(new Map());
  const previousPositions = useRef(new Map());
  const policyDialog = useRef(null);

  useLayoutEffect(() => {
    const positions = previousPositions.current;
    previousPositions.current = new Map();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [key, previousTop] of positions) {
      const row = preferenceRows.current.get(key);
      if (!row) continue;
      const distance = previousTop - row.getBoundingClientRect().top;
      if (Math.abs(distance) < 1) continue;
      row.animate([{ transform: `translateY(${distance}px)` }, { transform: "translateY(0)" }],
        { duration: 480, easing: "cubic-bezier(.22,.75,.25,1)" });
    }
  }, [preferences]);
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
  const canEdit = !studentId && isDeadlineOpen;

  const backTo = studentId
    ? `/advising/students/${studentId}`
    : "/home";
  const backLabel = studentId ? "Advising details" : "Home";
  const preferHistory = (user?.role === "ADVISOR" && Boolean(studentId)) || (user?.role === "STUDENT" && user?.studentType === "ADVISING");

  useEffect(() => {
    let cancelled = false;

    getSchedulingPreferences(studentId)
      .then((response) => {
        if (cancelled) return;
        const data = response.data;
        setPreferences(
          (data.preferences || []).map((p, idx) => ({
            ...p,
            _uiKey: `preference-${preferenceKey.current++}`,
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
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const handleAddPreference = () => {
    const newPriority = preferences.length + 1;
    setPreferences([
      ...preferences,
      {
        _uiKey: `preference-${preferenceKey.current++}`,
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
    const nextIndex = index + (direction === "up" ? -1 : 1);
    if (nextIndex < 0 || nextIndex >= preferences.length) return;
    previousPositions.current = new Map([...preferenceRows.current].map(([key, row]) => [key, row.getBoundingClientRect().top]));
    for (const row of preferenceRows.current.values()) row.getAnimations().forEach((animation) => animation.cancel());
    const updated = [...preferences];
    [updated[index], updated[nextIndex]] = [updated[nextIndex], updated[index]];
    setPreferences(updated.map((p, idx) => ({ ...p, priority: idx + 1 })));
  };

  const reportSubmissionError = (text) => {
    if (showStudentIsland) {
      operationToast.error({ key: "scheduling-preferences-save", title: "Unable to save preferences", description: text });
    } else {
      setMessage(text);
      setMessageType("error");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canEdit) return;
    setMessage("");

    if (showStudentIsland && !preferences.length && !note.trim()) {
      reportSubmissionError("Add at least one scheduling preference or a note before saving.");
      return;
    }

    // Validate that every preference has a valid value
    for (let i = 0; i < preferences.length; i++) {
      const pref = preferences[i];
      if (pref.value === undefined || pref.value === null || pref.value === "") {
        reportSubmissionError(`Please enter a value for preference #${i + 1}.`);
        return;
      }
      if (["PREFERRED_TIME_RANGE", "AVOIDED_TIME_RANGE"].includes(pref.type) &&
        (!pref.value?.start || !pref.value?.end || pref.value.start >= pref.value.end)) {
        reportSubmissionError(`Choose a time range with an end after the start for preference #${i + 1}.`);
        return;
      }
      if (typeof pref.value === "object" && pref.type === "PREFERRED_GROUP") {
        if (!pref.value.courseCode || !pref.value.courseCode.trim()) {
          reportSubmissionError(`Please specify a course code for preference #${i + 1}.`);
          return;
        }
      }
    }

    setSaving(true);
    if (showStudentIsland) operationToast.loading({ key: "scheduling-preferences-save", title: "Saving preferences" });
    try {
      const payload = preferences.map(({ type, value, priority }) => ({ type, value, priority }));
      const response = await submitSchedulingPreferences(payload, note, studentId);
      setPreferences(
        (response.data.preferences || []).map((p, idx) => ({
          ...p,
          _uiKey: `preference-${preferenceKey.current++}`,
          priority: idx + 1,
        }))
      );
      setNote(response.data.note || "");
      setLastSubmittedAt(response.data.lastSubmittedAt);
      setLastUpdatedAt(response.data.lastUpdatedAt);
      operationToast.success({ ...(showStudentIsland ? { key: "scheduling-preferences-save" } : {}), title: "Preferences saved", description: "Scheduling preferences saved successfully." });
    } catch (error) {
      reportSubmissionError(getApiErrorMessage(error, "Unable to save scheduling preferences."));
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
          disabled={!canEdit}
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
      const timeKind = pref.type === "PREFERRED_TIME_RANGE" ? "preferred" : "avoided";
      const startOptions = getWholeTimeOptions(start);
      const endOptions = getWholeTimeOptions(end);
      const matchedPreset =
        TIME_SLOT_PRESETS.find((preset) => preset.start === start && preset.end === end)?.label || "";

      return (
        <div className="time-range-fields">
          <div className="time-input-wrap">
            <label htmlFor={`pref-val-start-${index}`} className="time-sub-label">From</label>
            <select
              id={`pref-val-start-${index}`}
              className="pref-input time-whole-select"
              aria-label={`Preference ${index + 1} ${timeKind} start time`}
              value={start}
              onChange={(e) =>
                handleValueChange(index, {
                  ...(typeof pref.value === "object" ? pref.value : {}),
                  start: e.target.value,
                  end,
                })
              }
              disabled={!canEdit}
            >
              {startOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="time-input-wrap">
            <label htmlFor={`pref-val-end-${index}`} className="time-sub-label">To</label>
            <select
              id={`pref-val-end-${index}`}
              className="pref-input time-whole-select"
              aria-label={`Preference ${index + 1} ${timeKind} end time`}
              value={end}
              onChange={(e) =>
                handleValueChange(index, {
                  ...(typeof pref.value === "object" ? pref.value : {}),
                  start,
                  end: e.target.value,
                })
              }
              disabled={!canEdit}
            >
              {endOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <select
            className="pref-input time-presets-select"
            value={matchedPreset}
            onChange={(e) => {
              const preset = TIME_SLOT_PRESETS.find((p) => p.label === e.target.value);
              if (preset) {
                handleValueChange(index, {
                  ...(typeof pref.value === "object" && pref.value.day ? { day: pref.value.day } : {}),
                  start: preset.start,
                  end: preset.end,
                });
              }
            }}
            disabled={!canEdit}
            aria-label={`Preference ${index + 1} preset time slots`}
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
            aria-label={`Preference ${index + 1} course code`}
            value={courseCode}
            onChange={(e) =>
              handleValueChange(index, {
                ...groupVal,
                courseCode: e.target.value.toUpperCase(),
                componentType,
                groupNumber,
              })
            }
            disabled={!canEdit}
          />
          <select
            className="pref-input group-type-select"
            aria-label={`Preference ${index + 1} component type`}
            value={componentType}
            onChange={(e) =>
              handleValueChange(index, {
                ...groupVal,
                courseCode,
                componentType: e.target.value,
                groupNumber,
              })
            }
            disabled={!canEdit}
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
              aria-label={`Preference ${index + 1} group number`}
              value={groupNumber}
              onChange={(e) =>
                handleValueChange(index, {
                  ...groupVal,
                  courseCode,
                  componentType,
                  groupNumber: Math.max(1, parseInt(e.target.value) || 1),
                })
              }
              disabled={!canEdit}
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
        disabled={!canEdit}
      />
    );
  };

  const studentHeading = studentInfo
    ? `${studentInfo.studentName} (${studentInfo.studentGucId})`
    : "";

  return (
    <main className={`preferences-workspace advisor-plans-workspace advisor-directory-page${showStudentIsland ? " advisor-island-page advising-student-island-page" : ""}`}>
      <div className="advisor-plans-board">
        <section className="advisor-plan-block preferences-workspace-panel" aria-labelledby="preferences-page-title">
          <header className={`advisor-plan-block-heading${showStudentIsland ? " advising-student-navigation-header" : ""}`}>
            {showStudentIsland ? <AdvisingStudentNavigationRow /> : <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">
              <HistoryBackLink className="page-back-button" to={backTo} preferHistory><span aria-hidden="true">←</span>{preferHistory ? "Back" : backLabel}</HistoryBackLink>
            </div></div>}
            <div className="preferences-page-heading coordinator-directory-title-row">
              <button type="button" disabled={loading} className="coordinator-directory-summary-toggle" aria-expanded={summaryOpen}
                aria-controls="preferences-summary" onClick={() => setSummaryOpen((open) => !open)}>
                Summary
                <svg className="coordinator-summary-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m5 5 14 14M9 19h10V9" />
                </svg>
              </button>
              <h1 id="preferences-page-title">{studentId ? "Scheduling preferences" : "My scheduling preferences"}</h1>
              {studentId && (studentHeading || loading) && <p>{studentHeading || <SkeletonLine width="160px" />}</p>}
            </div>
            <div className="advisor-plans-home-slot coordinator-filter-slot preferences-save-slot"><div className="advisor-plans-home-cutout coordinator-filter-cutout preferences-header-actions">
              {canEdit && <span className="preferences-action-tooltip">
                <button type="submit" form="scheduling-preferences-form" className="page-back-button preferences-save-button preferences-icon-button" aria-label={saving ? "Saving preferences" : "Save preferences"} aria-describedby="preferences-save-tooltip" disabled={loading || saving}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/></svg>
                </button>
                <span role="tooltip" id="preferences-save-tooltip">{saving ? "Saving preferences..." : "Save preferences"}</span>
              </span>}
              <span className="preferences-action-tooltip">
                <button type="button" className="page-back-button preferences-policy-button preferences-icon-button" aria-label="Advisory policy and guarantee rules" aria-haspopup="dialog" onClick={() => policyDialog.current?.showModal()}><span aria-hidden="true">i</span></button>
                <span role="tooltip">Advisory policy</span>
              </span>
            </div></div>
          </header>
          <div className="advisor-plan-block-body preferences-page-content directory-scrollbar">
      {message ? (
        <p className={`feedback feedback-${messageType}`} role="alert">
          {message}
        </p>
      ) : null}

      {loading ? (
        <StudentDataSkeleton kind="preferences" label="Loading scheduling preferences..." staffView={Boolean(studentId)} />
      ) : (
        <>
          {/* Term and Deadline Overview Panel */}
          <div className="coordinator-directory-summary-cards" id="preferences-summary" aria-hidden={!summaryOpen} inert={!summaryOpen}>
            <div className="coordinator-directory-summary-clip">
              <div className="coordinator-directory-summary-content">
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
              </div>
            </div>
          </div>

          {!isDeadlineOpen && (
            <div className="admin-panel deadline-locked-panel">
              <p className="deadline-locked-text">
                <strong>Advising deadline has passed.</strong> Scheduling preferences for this term are locked
                and cannot be modified. You may review your submitted preferences below.
              </p>
            </div>
          )}

          {/* Preferences Form */}
          <form id="scheduling-preferences-form" onSubmit={handleSubmit} className="preferences-form"
            onInvalid={showStudentIsland ? (event) => {
              event.preventDefault();
              const label = event.target.getAttribute("aria-label");
              reportSubmissionError(`${label ? `${label}: ` : ""}${event.target.validationMessage}`);
            } : undefined}>
            <section className="admin-panel" aria-labelledby="prefs-heading">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title" id="prefs-heading">
                    Ranked Preferences
                  </h2>
                  <p className="section-meta">
                    Rank your preferences by priority. Your top priority (Rank 1) will be given highest precedence by your advisor.
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="secondary-button action-text-button"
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
                    <div key={pref._uiKey} className="pref-card-row" ref={(node) => { if (node) preferenceRows.current.set(pref._uiKey, node); else preferenceRows.current.delete(pref._uiKey); }}>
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
                            disabled={!canEdit}
                          >
                            {PREFERENCE_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="pref-field-group pref-value-field-group">
                          {["PREFERRED_TIME_RANGE", "AVOIDED_TIME_RANGE", "PREFERRED_GROUP"].includes(pref.type) ? (
                            <span className="pref-field-label">Preference Details</span>
                          ) : (
                            <label htmlFor={`pref-val-${index}`} className="pref-field-label">
                              Preference Details
                            </label>
                          )}
                          {renderValueInput(pref, index)}
                        </div>
                      </div>

                      {canEdit && (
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
              <textarea
                className="pref-note-textarea"
                aria-labelledby="note-heading"
                rows={4}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. I work part-time on Thursdays, so a day off then would help most..."
                disabled={!canEdit}
                maxLength={1000}
              />
              <span className="char-count-meta">{note.length} / 1000 characters</span>
            </section>

          </form>
        </>
      )}
          </div>
        </section>
      </div>
      <dialog ref={policyDialog} className="preferences-policy-dialog" aria-labelledby="preferences-policy-title" onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
      }}>
        <header><h2 id="preferences-policy-title">Advisory Policy &amp; Guarantee Rules</h2><button type="button" aria-label="Close advisory policy" onClick={() => policyDialog.current.close()}>✕</button></header>
        <p>Preferences are considered by your academic advisor when preparing draft timetables. <strong>Preferences are not guaranteed</strong> and cannot override mandatory courses, prerequisites, published offerings, group capacity, timetable-clash rules, credit-hour limits, or approved extra-hour rules.</p>
      </dialog>
    </main>
  );
}
