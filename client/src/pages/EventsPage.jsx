import { useCallback, useEffect, useMemo, useState } from "react";
import { deleteMyEvent, getMyEvents, syncMyEvent } from "../api/eventApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { getApiErrorMessage } from "../api/authApi";
import { useAuth } from "../context/useAuth";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import HistoryBackLink from "../components/HistoryBackLink";
import StudentEventModal from "../components/StudentEventModal";
import CalendarConnectionPanel from "./CalendarConnectionPanel";
import ConfirmDialog from "./ConfirmDialog";
import { operationToast } from "../utils/operationToast";
import { captureOperationFeedback } from "../utils/operationFeedback";
import {
  CATEGORY_LABELS,
  EVENT_CATEGORIES,
  REMINDER_OPTIONS,
  buildGoogleCalendarTemplateUrl,
  formatEventTiming,
} from "../utils/studentEventFormat";
import "../components/studentEvents.css";
import "./schedule.css";
import "./coordinator.css";
import "./advisorGraduationPlans.css";
import "./scheduleWorkspace.css";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./directoryScrollbar.css";

const categoryClassName = (category) =>
  `event-category-pill is-${String(category || "general").toLowerCase()}`;

const reminderLabelFor = (minutes) => {
  if (minutes === null || minutes === undefined) return "";
  const match = REMINDER_OPTIONS.find((item) => item.value === String(minutes));
  return match ? match.label : `${minutes} minutes before`;
};

export default function EventsPage() {
  const { user } = useAuth();
  const island = useAdvisorNavigation();
  const showIsland = user?.role === "STUDENT" && island?.enabled;
  const showAdvisingIsland = showIsland && user?.studentType === "ADVISING";

  const [events, setEvents] = useState([]);
  const [calendarStatus, setCalendarStatus] = useState("DISCONNECTED");
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [viewMode, setViewMode] = useState("upcoming");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [syncingId, setSyncingId] = useState("");

  const loadEvents = useCallback(async (mode = viewMode) => {
    const params = mode === "upcoming" ? { upcoming: true } : {};
    const { data } = await getMyEvents(params);
    setEvents(data.events || []);
    setCalendarStatus(data.calendarStatus || "DISCONNECTED");
  }, [viewMode]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getMyEvents(viewMode === "upcoming" ? { upcoming: true } : {}),
      getStudentSchedule().catch(() => null),
    ])
      .then(([eventsRes, scheduleRes]) => {
        if (!active) return;
        setEvents(eventsRes.data.events || []);
        setCalendarStatus(eventsRes.data.calendarStatus || "DISCONNECTED");
        if (scheduleRes?.data) setSchedule(scheduleRes.data);
        setError("");
      })
      .catch((err) => {
        if (active) setError(getApiErrorMessage(err, "Unable to load your events."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewMode]);

  const handleViewModeChange = (nextMode) => {
    if (nextMode === viewMode) return;
    setLoading(true);
    setViewMode(nextMode);
  };

  const filteredEvents = useMemo(() => {
    const term = search.trim().toLowerCase();
    return events.filter((eventItem) => {
      if (categoryFilter !== "ALL" && eventItem.category !== categoryFilter) {
        return false;
      }
      if (!term) return true;
      const haystacks = [
        eventItem.title,
        eventItem.description,
        eventItem.location,
        eventItem.course?.code,
        eventItem.course?.name,
        CATEGORY_LABELS[eventItem.category],
      ];
      return haystacks.some((item) => String(item || "").toLowerCase().includes(term));
    });
  }, [events, categoryFilter, search]);

  const handleRetrySync = async (eventItem) => {
    if (syncingId) return;
    setSyncingId(eventItem.id);
    try {
      const { data } = await syncMyEvent(eventItem.id);
      operationToast.success({
        key: "student-event-sync",
        title: "Event synced",
        description: data.message,
      });
      await loadEvents(viewMode);
    } catch (err) {
      captureOperationFeedback("error", {
        key: "student-event-sync",
        title: "Google Calendar sync failed",
        description: getApiErrorMessage(err, "Unable to sync this event."),
      });
    } finally {
      setSyncingId("");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const { data } = await deleteMyEvent(deleteTarget.id);
      operationToast.success({
        key: "student-event-delete",
        title: "Event deleted",
        description: data.message,
      });
      setDeleteTarget(null);
      await loadEvents(viewMode);
    } catch (err) {
      setDeleteError(getApiErrorMessage(err, "Unable to delete this event."));
    } finally {
      setDeleting(false);
    }
  };

  const openCreate = () => {
    setEditingEvent(null);
    setModalOpen(true);
  };

  const openEdit = (eventItem) => {
    setEditingEvent(eventItem);
    setModalOpen(true);
  };

  return (
    <main
      className={`student-home-page schedule-student-dashboard advisor-plans-workspace advisor-directory-page schedule-workspace${
        showIsland
          ? showAdvisingIsland
            ? " advisor-island-page advising-student-island-page"
            : " advisor-island-page normal-student-island-page"
          : ""
      }`}
    >
      <div className="advisor-plans-board">
        <section
          className="advisor-plan-block schedule-workspace-panel"
          aria-labelledby="events-page-heading"
        >
          <header
            className={`advisor-plan-block-heading${
              showAdvisingIsland
                ? " advising-student-navigation-header"
                : showIsland
                  ? " normal-student-schedule-header"
                  : ""
            }`}
          >
            {showAdvisingIsland ? (
              <AdvisingStudentNavigationRow />
            ) : showIsland ? (
              <NormalStudentNavigationRow />
            ) : (
              <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <HistoryBackLink to="/home" className="page-back-button">
                    <span aria-hidden="true">←</span>Home
                  </HistoryBackLink>
                </div>
              </div>
            )}

            <div className="schedule-page-heading">
              <h1 id="events-page-heading">My events</h1>
              <ul
                className="standard-student-schedule-tags schedule-page-tags"
                aria-label="Events summary"
              >
                <li>
                  <strong>{events.length}</strong> {viewMode === "upcoming" ? "upcoming" : "total"} event
                  {events.length === 1 ? "" : "s"}
                </li>
                <li>
                  Google Calendar:{" "}
                  {calendarStatus === "CONNECTED"
                    ? "Connected (auto-sync active)"
                    : calendarStatus === "ERROR"
                      ? "Reconnect required"
                      : "Not connected"}
                </li>
              </ul>
            </div>
          </header>

          <div className="advisor-plan-block-body schedule-page-content directory-scrollbar">
            <div className="events-page-controls">
              <div className="events-filter-group" role="group" aria-label="Timeframe and category">
                <button
                  type="button"
                  className={`events-filter-chip${viewMode === "upcoming" ? " is-active" : ""}`}
                  onClick={() => handleViewModeChange("upcoming")}
                >
                  Upcoming
                </button>
                <button
                  type="button"
                  className={`events-filter-chip${viewMode === "all" ? " is-active" : ""}`}
                  onClick={() => handleViewModeChange("all")}
                >
                  All events
                </button>
                <button
                  type="button"
                  className={`events-filter-chip${categoryFilter === "ALL" ? " is-active" : ""}`}
                  onClick={() => setCategoryFilter("ALL")}
                >
                  All types
                </button>
                {EVENT_CATEGORIES.map((category) => (
                  <button
                    key={category.value}
                    type="button"
                    className={`events-filter-chip${
                      categoryFilter === category.value ? " is-active" : ""
                    }`}
                    onClick={() => setCategoryFilter(category.value)}
                  >
                    {category.label}
                  </button>
                ))}
              </div>

              <div className="dashboard-events-actions">
                <input
                  type="search"
                  className="events-search-input"
                  aria-label="Search events"
                  placeholder="Search title, course, or notes..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button type="button" className="event-add-button" onClick={openCreate}>
                  + Add event
                </button>
              </div>
            </div>

            {loading && (
              <p className="student-home-message" role="status">
                Loading your events...
              </p>
            )}
            {!loading && error && (
              <p className="eligible-courses-error" role="alert">
                {error}
              </p>
            )}
            {!loading && !error && filteredEvents.length === 0 && (
              <div className="admin-panel">
                <p className="admin-hint">
                  {events.length === 0
                    ? "No events found yet. Click “+ Add event” to create a quiz, exam, deadline, or reminder."
                    : "No events match the current filter or search."}
                </p>
              </div>
            )}

            {!loading && !error && filteredEvents.length > 0 && (
              <div className="events-list-grid">
                {filteredEvents.map((eventItem) => (
                  <article key={eventItem.id} className="event-full-card">
                    <div className="event-card-top">
                      <span className={categoryClassName(eventItem.category)}>
                        {CATEGORY_LABELS[eventItem.category] || eventItem.category}
                        {eventItem.course?.code ? ` · ${eventItem.course.code}` : ""}
                      </span>
                      {eventItem.syncStatus === "SYNCED" ? (
                        <span className="event-sync-pill">Synced to Google</span>
                      ) : eventItem.syncStatus === "FAILED" ? (
                        <span className="event-sync-pill is-failed">Sync failed</span>
                      ) : calendarStatus === "CONNECTED" ? (
                        <span className="event-sync-pill is-local">Pending sync</span>
                      ) : (
                        <span className="event-sync-pill is-local">Local only</span>
                      )}
                    </div>

                    <h2 className="dashboard-event-title">{eventItem.title}</h2>
                    <p className="dashboard-event-meta">{formatEventTiming(eventItem)}</p>

                    {(eventItem.location || eventItem.reminderMinutes !== null) && (
                      <p className="dashboard-event-meta">
                        {[
                          eventItem.location ? `Location: ${eventItem.location}` : "",
                          eventItem.reminderMinutes !== null && eventItem.reminderMinutes !== undefined
                            ? `Reminder: ${reminderLabelFor(eventItem.reminderMinutes)}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}

                    {eventItem.description && (
                      <p className="event-full-description">{eventItem.description}</p>
                    )}

                    {eventItem.syncStatus === "FAILED" && eventItem.syncError && (
                      <p className="eligible-courses-error" role="status">
                        {eventItem.syncError}
                      </p>
                    )}

                    <div className="event-full-footer">
                      <div className="dashboard-events-actions">
                        {eventItem.googleEventLink ? (
                          <a
                            className="event-card-btn"
                            href={eventItem.googleEventLink}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            Open in Google ↗
                          </a>
                        ) : (
                          <a
                            className="event-card-btn"
                            href={buildGoogleCalendarTemplateUrl(eventItem)}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            Add to Google ↗
                          </a>
                        )}
                        {calendarStatus === "CONNECTED" && eventItem.syncStatus !== "SYNCED" && (
                          <button
                            type="button"
                            className="event-card-btn"
                            onClick={() => handleRetrySync(eventItem)}
                            disabled={syncingId === eventItem.id}
                          >
                            {syncingId === eventItem.id ? "Syncing..." : "Sync now"}
                          </button>
                        )}
                      </div>

                      <div className="dashboard-events-actions">
                        <button
                          type="button"
                          className="event-card-btn"
                          onClick={() => openEdit(eventItem)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="event-card-btn is-danger"
                          onClick={() => {
                            setDeleteError("");
                            setDeleteTarget(eventItem);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <CalendarConnectionPanel
              scheduleStatus={schedule?.status}
              onConnectionChanged={() => loadEvents(viewMode)}
            />
          </div>
        </section>
      </div>

      <StudentEventModal
        isOpen={modalOpen}
        initialEvent={editingEvent}
        courses={schedule?.courses || []}
        calendarStatus={calendarStatus}
        onClose={() => setModalOpen(false)}
        onSaved={() => loadEvents(viewMode)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete event?"
        description={
          deleteTarget
            ? `Delete “${deleteTarget.title}”?${
                deleteTarget.googleEventLink
                  ? " Its copy in your connected Google Calendar will also be removed."
                  : ""
              }`
            : ""
        }
        confirmLabel="Delete event"
        busy={deleting}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError("");
          }
        }}
      />
    </main>
  );
}
