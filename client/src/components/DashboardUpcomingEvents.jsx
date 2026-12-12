import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { syncMyEvent } from "../api/eventApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { captureOperationFeedback } from "../utils/operationFeedback";
import {
  CATEGORY_LABELS,
  buildGoogleCalendarTemplateUrl,
  formatEventTiming,
} from "../utils/studentEventFormat";
import StudentEventModal from "./StudentEventModal";
import "./studentEvents.css";

const categorySlug = (category) => String(category || "general").toLowerCase();

const categoryClassName = (category) =>
  `event-category-pill is-${categorySlug(category)}`;

export default function DashboardUpcomingEvents({
  events = null,
  loading = false,
  error = "",
  calendarStatus = "DISCONNECTED",
  courses = [],
  onEventsChanged,
}) {
  const headingId = useId();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [retryingId, setRetryingId] = useState("");

  const allUpcoming = Array.isArray(events) ? events : [];
  const previewEvents = allUpcoming.slice(0, 4);

  const openCreate = () => {
    setEditingEvent(null);
    setModalOpen(true);
  };

  const openEdit = (eventItem) => {
    setEditingEvent(eventItem);
    setModalOpen(true);
  };

  const handleRetrySync = async (eventItem) => {
    if (retryingId) return;
    setRetryingId(eventItem.id);
    try {
      const { data } = await syncMyEvent(eventItem.id);
      operationToast.success({
        key: "student-event-sync",
        title: "Event synced",
        description: data.message,
      });
      if (onEventsChanged) await onEventsChanged();
    } catch (err) {
      captureOperationFeedback("error", {
        key: "student-event-sync",
        title: "Google Calendar sync failed",
        description: getApiErrorMessage(err, "Unable to sync event."),
      });
    } finally {
      setRetryingId("");
    }
  };

  return (
    <section className="dashboard-events-section directory-scrollbar" aria-labelledby={headingId}>
      <div className="dashboard-events-header">
        <div className="dashboard-events-heading-group">
          <h2 id={headingId}>Upcoming events</h2>
          {!loading && !error && (
            <span className="dashboard-events-count" aria-label={`${allUpcoming.length} upcoming events`}>
              {allUpcoming.length}
            </span>
          )}
          {calendarStatus === "CONNECTED" ? (
            <span className="dashboard-calendar-pill is-connected" title="Events automatically sync to Google Calendar">
              Google Calendar connected
            </span>
          ) : (
            <Link className="dashboard-calendar-pill is-disconnected" to="/my/events">
              Connect Google Calendar
            </Link>
          )}
        </div>
        <div className="dashboard-events-actions">
          <button type="button" className="event-add-button" onClick={openCreate}>
            + Add event
          </button>
          <Link className="event-view-all-link" to="/my/events">
            All events
          </Link>
        </div>
      </div>

      {loading && (
        <p className="dashboard-event-meta" role="status">
          Loading upcoming events...
        </p>
      )}
      {!loading && error && (
        <p className="dashboard-event-meta" role="status">
          {error}
        </p>
      )}
      {!loading && !error && previewEvents.length === 0 && (
        <div className="dashboard-events-empty">
          <p className="dashboard-event-meta">
            No upcoming events yet. Add quizzes, exams, or deadlines and sync them with Google Calendar.
          </p>
        </div>
      )}
      {!loading && !error && previewEvents.length > 0 && (
        <ul className="dashboard-events-list">
          {previewEvents.map((eventItem) => (
            <li key={eventItem.id} className={`dashboard-event-card is-${categorySlug(eventItem.category)}`}>
              <div className="event-card-top">
                <span className={categoryClassName(eventItem.category)}>
                  {CATEGORY_LABELS[eventItem.category] || eventItem.category}
                  {eventItem.course?.code ? ` · ${eventItem.course.code}` : ""}
                </span>
                {eventItem.syncStatus === "SYNCED" ? (
                  <span className="event-sync-pill">Synced</span>
                ) : eventItem.syncStatus === "FAILED" ? (
                  <span className="event-sync-pill is-failed" title={eventItem.syncError || undefined}>
                    Sync failed
                  </span>
                ) : calendarStatus === "CONNECTED" ? (
                  <span className="event-sync-pill is-local">Pending sync</span>
                ) : (
                  <span className="event-sync-pill is-local">Local only</span>
                )}
              </div>

              <h3 className="dashboard-event-title">{eventItem.title}</h3>
              <p className="dashboard-event-meta">
                {formatEventTiming(eventItem)}
                {eventItem.location ? ` · ${eventItem.location}` : ""}
              </p>

              <div className="dashboard-event-links">
                <button
                  type="button"
                  className="event-inline-action"
                  onClick={() => openEdit(eventItem)}
                >
                  Edit
                </button>
                {calendarStatus === "CONNECTED" && eventItem.syncStatus !== "SYNCED" && (
                  <button
                    type="button"
                    className="event-inline-action"
                    onClick={() => handleRetrySync(eventItem)}
                    disabled={retryingId === eventItem.id}
                  >
                    {retryingId === eventItem.id ? "Syncing..." : "Retry sync"}
                  </button>
                )}
                {eventItem.googleEventLink ? (
                  <a
                    className="event-inline-action"
                    href={eventItem.googleEventLink}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Open in Google ↗
                  </a>
                ) : (
                  <a
                    className="event-inline-action"
                    href={buildGoogleCalendarTemplateUrl(eventItem)}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Add to Google ↗
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <StudentEventModal
        isOpen={modalOpen}
        initialEvent={editingEvent}
        courses={courses}
        calendarStatus={calendarStatus}
        onClose={() => setModalOpen(false)}
        onSaved={() => {
          if (onEventsChanged) return onEventsChanged();
          return undefined;
        }}
      />
    </section>
  );
}
