import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createMyEvent, updateMyEvent } from "../api/eventApi";
import { getApiErrorMessage } from "../api/authApi";
import DatePicker from "./DatePicker";
import GoogleTimePicker from "./GoogleTimePicker";
import {
  EVENT_CATEGORIES,
  REMINDER_OPTIONS,
  minutesToTime,
  timeToMinutes,
} from "../utils/studentEventFormat";
import { operationToast } from "../utils/operationToast";
import "./studentEvents.css";

const todayIso = () => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const initialStateFor = (event) => ({
  title: event?.title || "",
  category: event?.category || "QUIZ",
  courseId: event?.course?.id || "",
  isAllDay: Boolean(event?.isAllDay),
  startDate: event?.startDate || todayIso(),
  startTime: event?.isAllDay ? "" : event?.startTime || "09:00",
  endDate: event?.endDate || "",
  endTime: event?.isAllDay ? "" : event?.endTime || "",
  location: event?.location || "",
  reminderMinutes:
    event?.reminderMinutes !== null && event?.reminderMinutes !== undefined
      ? String(event.reminderMinutes)
      : "",
  description: event?.description || "",
});

function StudentEventDialogBody({
  initialEvent,
  courses,
  calendarStatus,
  onClose,
  onSaved,
}) {
  const isEditing = Boolean(initialEvent?.id);
  const [form, setForm] = useState(() => initialStateFor(initialEvent));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [saving, onClose]);

  const setField = (key, value) => {
    setError("");
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleStartTimeChange = (nextStartTime) => {
    setError("");
    setForm((prev) => {
      const sameDay = !prev.endDate || prev.endDate === prev.startDate;
      if (!sameDay || !prev.endTime) {
        return { ...prev, startTime: nextStartTime };
      }
      const oldStart = timeToMinutes(prev.startTime);
      const oldEnd = timeToMinutes(prev.endTime);
      const newStart = timeToMinutes(nextStartTime);
      if (oldStart !== null && oldEnd !== null && newStart !== null && oldEnd > oldStart) {
        const shiftedEnd = newStart + (oldEnd - oldStart);
        if (shiftedEnd < 24 * 60) {
          return { ...prev, startTime: nextStartTime, endTime: minutesToTime(shiftedEnd) };
        }
        return { ...prev, startTime: nextStartTime, endTime: "" };
      }
      return { ...prev, startTime: nextStartTime };
    });
  };

  const handleAllDayChange = (checked) => {
    setError("");
    setForm((prev) => ({
      ...prev,
      isAllDay: checked,
      startTime: checked ? "" : prev.startTime || "09:00",
      endTime: checked ? "" : prev.endTime,
    }));
  };

  const validate = () => {
    if (!form.title.trim()) return "Event name is required.";
    if (form.title.trim().length > 150) return "Event name must be 150 characters or fewer.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startDate)) return "Start date is required.";
    if (form.isAllDay) {
      if (form.endDate && form.endDate < form.startDate) {
        return "End date must be on or after the start date.";
      }
      return "";
    }
    if (!form.startTime) return "Start time is required for timed events.";
    if (form.endDate && !form.endTime) {
      return "Specify an end time when choosing a separate end date.";
    }
    if (form.endTime) {
      const effectiveEndDate = form.endDate || form.startDate;
      if (`${effectiveEndDate}T${form.endTime}` <= `${form.startDate}T${form.startTime}`) {
        return "End date and time must be after the start date and time.";
      }
    }
    return "";
  };

  const handleSubmit = async (submitEvent) => {
    submitEvent.preventDefault();
    if (saving) return;
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    const payload = {
      title: form.title.trim(),
      category: form.category,
      courseId: form.courseId || null,
      isAllDay: form.isAllDay,
      startDate: form.startDate,
      startTime: form.isAllDay ? "" : form.startTime,
      endDate: form.endDate || "",
      endTime: form.isAllDay ? "" : form.endTime || "",
      location: form.location.trim(),
      reminderMinutes: form.reminderMinutes === "" ? null : Number(form.reminderMinutes),
      description: form.description.trim(),
    };

    setSaving(true);
    setError("");
    try {
      const { data } = isEditing
        ? await updateMyEvent(initialEvent.id, payload)
        : await createMyEvent(payload);
      operationToast.success({
        key: "student-event-save",
        title: isEditing ? "Event updated" : "Event created",
        description: data.message,
      });
      if (onSaved) await onSaved(data);
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, "Unable to save event."));
    } finally {
      setSaving(false);
    }
  };

  const courseOptions = (courses || []).filter((course) => course?.courseId && course?.code);
  const sameDay = !form.endDate || form.endDate === form.startDate;

  return createPortal(
    <div
      className="modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="modal-content student-event-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-event-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header-row">
          <h2 className="modal-title" id="student-event-modal-title">
            {isEditing ? "Edit event" : "Add event"}
          </h2>
          <button
            type="button"
            className="student-event-close"
            onClick={onClose}
            disabled={saving}
            aria-label="Close event dialog"
          >
            ✕
          </button>
        </div>
        <p className="modal-description">
          Add quizzes, exams, deadlines, or personal reminders compatible with Google Calendar.
        </p>

        <form className="student-event-form" onSubmit={handleSubmit} noValidate>
          {error && (
            <p className="eligible-courses-error" role="alert">
              {error}
            </p>
          )}

          <div className="student-event-form-grid">
            <div className="student-event-field is-full">
              <label htmlFor="event-title-input">Event name</label>
              <input
                id="event-title-input"
                type="text"
                className="student-event-input"
                maxLength={150}
                required
                placeholder="e.g., CSEN 401 Midterm Quiz"
                value={form.title}
                onChange={(e) => setField("title", e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="student-event-field">
              <label htmlFor="event-category-select">Category</label>
              <select
                id="event-category-select"
                className="student-event-input"
                value={form.category}
                onChange={(e) => setField("category", e.target.value)}
                disabled={saving}
              >
                {EVENT_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="student-event-field">
              <label htmlFor="event-course-select">Course (optional)</label>
              <select
                id="event-course-select"
                className="student-event-input"
                value={form.courseId}
                onChange={(e) => setField("courseId", e.target.value)}
                disabled={saving}
              >
                <option value="">None (personal / general)</option>
                {courseOptions.map((course) => (
                  <option key={course.courseId} value={course.courseId}>
                    {course.code} — {course.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="student-event-field is-full gcal-schedule-card">
              <div className="gcal-schedule-toolbar">
                <span className="gcal-schedule-heading">Date &amp; time</span>
                <div className="gcal-schedule-meta">
                  <label className="student-event-checkbox">
                    <input
                      type="checkbox"
                      checked={form.isAllDay}
                      onChange={(e) => handleAllDayChange(e.target.checked)}
                      disabled={saving}
                    />
                    All-day
                  </label>
                  <span className="gcal-timezone-pill" title="Events are saved in Cairo local time">
                    Cairo (Africa/Cairo)
                  </span>
                </div>
              </div>

              <div className="gcal-schedule-rows">
                <div className="gcal-schedule-row">
                  <div className="student-event-field">
                    <label htmlFor="event-start-date">Start date</label>
                    <DatePicker
                      id="event-start-date"
                      name="startDate"
                      label="Start date"
                      value={form.startDate}
                      onChange={(e) => setField("startDate", e.target.value)}
                      required
                      disabled={saving}
                    />
                  </div>
                  {!form.isAllDay && (
                    <div className="student-event-field">
                      <label htmlFor="event-start-time">Start time</label>
                      <GoogleTimePicker
                        id="event-start-time"
                        label="Start time"
                        value={form.startTime}
                        onChange={handleStartTimeChange}
                        placeholder="e.g. 9:00 AM"
                        disabled={saving}
                      />
                    </div>
                  )}
                </div>

                <div className="gcal-schedule-row">
                  <div className="student-event-field">
                    <label htmlFor="event-end-date">End date (optional)</label>
                    <DatePicker
                      id="event-end-date"
                      name="endDate"
                      label="End date"
                      min={form.startDate || undefined}
                      value={form.endDate}
                      onChange={(e) => setField("endDate", e.target.value)}
                      disabled={saving}
                    />
                  </div>
                  {!form.isAllDay && (
                    <div className="student-event-field">
                      <label htmlFor="event-end-time">End time (optional)</label>
                      <GoogleTimePicker
                        id="event-end-time"
                        label="End time"
                        value={form.endTime}
                        onChange={(next) => setField("endTime", next)}
                        placeholder="Add end time"
                        allowEmpty
                        emptyLabel="No end time"
                        referenceTime={form.startTime}
                        sameDay={sameDay}
                        disabled={saving}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="student-event-field">
              <label htmlFor="event-location-input">Location (optional)</label>
              <input
                id="event-location-input"
                type="text"
                className="student-event-input"
                maxLength={200}
                placeholder="e.g., C7.204 or Online"
                value={form.location}
                onChange={(e) => setField("location", e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="student-event-field">
              <label htmlFor="event-reminder-select">Reminder</label>
              <select
                id="event-reminder-select"
                className="student-event-input"
                value={form.reminderMinutes}
                onChange={(e) => setField("reminderMinutes", e.target.value)}
                disabled={saving}
              >
                {REMINDER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="student-event-field is-full">
              <label htmlFor="event-description-input">Description / notes (optional)</label>
              <textarea
                id="event-description-input"
                className="student-event-input student-event-textarea"
                maxLength={2000}
                placeholder="Topics covered, submission instructions, or materials to bring..."
                value={form.description}
                onChange={(e) => setField("description", e.target.value)}
                disabled={saving}
              />
            </div>
          </div>

          <p className="student-event-sync-note">
            {calendarStatus === "CONNECTED"
              ? "Google Calendar is connected: saving automatically adds or updates this event in your GUC Schedule & Events calendar."
              : "Connect Google Calendar from Events or Schedule anytime to auto-sync new events, or use Add to Google after saving."}
          </p>

          <div className="modal-footer">
            <button
              type="button"
              className="ghost-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-button action-text-button"
              disabled={saving}
            >
              {saving ? "Saving..." : isEditing ? "Save changes" : "Save event"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export default function StudentEventModal({
  isOpen,
  initialEvent = null,
  courses = [],
  calendarStatus = "DISCONNECTED",
  onClose,
  onSaved,
}) {
  if (!isOpen) return null;
  return (
    <StudentEventDialogBody
      key={initialEvent?.id || "new"}
      initialEvent={initialEvent}
      courses={courses}
      calendarStatus={calendarStatus}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
