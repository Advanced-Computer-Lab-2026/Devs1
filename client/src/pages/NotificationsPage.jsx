import { formatTimestamp } from "../utils/dateFormat";
import TableSearch from "../components/TableSearch";
import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import api from "../api/axios";
import { operationToast } from "../utils/operationToast";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import { useAuth } from "../context/useAuth";
import "./notifications.css";

const formatDate = (value) => formatTimestamp(value, { fallback: "Date unavailable" });

const getNotificationCategory = (notification) => {
  const type = String(notification?.type || "").toUpperCase();
  const entityType = String(notification?.relatedEntity?.entityType || "");

  if (type.includes("ROOM_RESERVATION") || entityType === "RoomReservation") return "Room Reservations";
  if (type.includes("GRADUATION_PLAN") || entityType === "GraduationPlan") return "Graduation Plans";
  if (type.includes("EXIT_EXAM") || entityType === "ExitExamRequest") return "Exit Exams";
  if (
    type.includes("FINANCIAL") ||
    type.includes("PAYMENT") ||
    type.includes("DEFERRED_CHARGE") ||
    type.includes("REFUND") ||
    entityType === "FinancialRecord"
  ) {
    return "Financial & Payments";
  }
  if (type.includes("EXTRA_HOURS") || entityType === "ExtraHoursRequest") return "Extra Hours";
  if (type.includes("MANDATORY_COURSE_REMOVAL") || entityType === "MandatoryCourseRemovalRequest") {
    return "Mandatory Removal";
  }
  if (type.includes("SLOT_CHANGE") || entityType === "SlotChangeRequest") return "Slot Changes";
  if (type.includes("SWAP") || entityType === "WholeScheduleSwapRequest") return "Schedule Swaps";
  if (type.includes("SCHEDULE") || entityType === "Schedule") return "Schedules";
  if (type.includes("ADVISOR") || ["Student", "User", "AdvisorAssignment"].includes(entityType)) return "Advising & Students";
  if (
    type.includes("COURSE") ||
    type.includes("TERM") ||
    type.includes("BACHELOR") ||
    ["Course", "CourseOffering", "AcademicTerm", "BachelorProject", "BachelorOffering"].includes(entityType)
  ) {
    return "Courses & Terms";
  }
  if (!type) return "General";
  return type
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
};

export default function NotificationsPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [markingId, setMarkingId] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");

  useEffect(() => {
    let cancelled = false;
    api
      .get("/api/notifications")
      .then(({ data }) => {
        if (!cancelled) setNotifications(data.notifications || []);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadFailed(true);
          setMessage(
            getApiErrorMessage(error, "Unable to load your notifications.")
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, retryCount]);

  const handleMarkAsRead = async (notificationId) => {
    setMarkingId(notificationId);
    setMessage("");

    try {
      await api.patch(
        `/api/notifications/${encodeURIComponent(notificationId)}/read`
      );

      setNotifications((current) =>
        current.map((notification) =>
          notification._id === notificationId
            ? { ...notification, isRead: true }
            : notification
        )
      );
      operationToast.success({
        key: `notification-read:${notificationId}`,
        title: "Notification marked as read",
        description: "It is no longer counted as unread.",
      });
    } catch (error) {
      const errorMessage = getApiErrorMessage(
        error,
        "Unable to mark the notification as read."
      );
      setMessage(errorMessage);
      operationToast.error({
        key: `notification-read:${notificationId}`,
        title: "Unable to mark notification as read",
        description: errorMessage,
      });
    } finally {
      setMarkingId(null);
    }
  };

  const unreadCount = notifications.filter(
    (notification) => !notification.isRead
  ).length;

  const categoryOptions = useMemo(() => {
    const unique = new Set(notifications.map((notification) => getNotificationCategory(notification)));
    return [...unique].sort((a, b) => a.localeCompare(b));
  }, [notifications]);

  const trimmedSearch = searchText.trim().toLowerCase();
  const hasActiveFilters = Boolean(
    trimmedSearch || statusFilter !== "ALL" || categoryFilter !== "ALL"
  );
  const clearFilters = () => {
    setSearchText("");
    setStatusFilter("ALL");
    setCategoryFilter("ALL");
  };

  const filteredNotifications = useMemo(
    () =>
      notifications.filter((notification) => {
        if (statusFilter === "UNREAD" && notification.isRead) return false;
        if (statusFilter === "READ" && !notification.isRead) return false;
        if (
          categoryFilter !== "ALL" &&
          getNotificationCategory(notification) !== categoryFilter
        ) {
          return false;
        }
        if (trimmedSearch) {
          const haystack = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();
          if (!haystack.includes(trimmedSearch)) return false;
        }
        return true;
      }),
    [notifications, statusFilter, categoryFilter, trimmedSearch]
  );

  const notificationFilters = (
    <>


      <label>
        Status
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option value="ALL">All notifications</option>
          <option value="UNREAD">Unread only</option>
          <option value="READ">Read only</option>
        </select>
      </label>

      <label>
        Category / Type
        <select
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value)}
        >
          <option value="ALL">All categories</option>
          {categoryOptions.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </label>

      {hasActiveFilters ? (
        <div className="coordinator-filter-actions">
          <button className="action-text-button" type="button" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      ) : null}
    </>
  );

  const countLabel = loading
    ? "Loading…"
    : `${unreadCount} unread · ${notifications.length} total`;

  return (
    <div className="directory-body-scroll notifications-directory">
      <AdvisingDirectoryLayout
        title="Notifications"
        filters={notificationFilters}
        onResetFilters={clearFilters}
        headerSearch={<TableSearch label="Search notifications"><input
          type="search"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="Title or message"
        /></TableSearch>}
        busy={loading}
        headerStudentCount={countLabel}
      >
        <div className="notifications-page">
          {message ? (
            <div className="notifications-alert" role="alert">
              <p>{message}</p>
              {loadFailed ? (
                <button
                  className="notification-read-action action-text-button"
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setLoadFailed(false);
                    setMessage("");
                    setRetryCount((count) => count + 1);
                  }}
                >
                  Try again
                </button>
              ) : null}
            </div>
          ) : null}

          {loading ? (
            <ContentSkeleton
              variant="notification-feed"
              cards={4}
              refreshing={notifications.length > 0}
              label="Loading notifications..."
            />
          ) : null}

          {!loading && !loadFailed && notifications.length === 0 ? (
            <div className="notifications-state">
              <p>You have no notifications yet.</p>
            </div>
          ) : null}

          {!loading &&
          !loadFailed &&
          notifications.length > 0 &&
          filteredNotifications.length === 0 ? (
            <div className="notifications-state">
              <p>No notifications match your current filters.</p>
              <button
                className="notification-read-action action-text-button"
                type="button"
                onClick={clearFilters}
              >
                Clear filters
              </button>
            </div>
          ) : null}

          {!loadFailed && filteredNotifications.length > 0 ? (
            <section className="notifications-list" aria-label="Your notifications">
              {filteredNotifications.map((notification) => {
                const category = getNotificationCategory(notification);
                return (
                  <article
                    className={`notification-card${notification.isRead ? " is-read" : " is-unread"}`}
                    key={notification._id}
                    aria-label={
                      notification.isRead ? "Read notification" : "Unread notification"
                    }
                  >
                    <div className="notification-marker" aria-hidden="true" />
                    <div className="notification-content">
                      <div className="notification-heading">
                        <div className="notification-title-group">
                          <h3>{notification.title}</h3>
                          <span className="notification-category">{category}</span>
                        </div>
                        <time dateTime={notification.createdAt}>
                          {formatDate(notification.createdAt)}
                        </time>
                      </div>
                      <p>{notification.message}</p>
                    </div>
                    {!notification.isRead || notification.relatedEntity?.entityType === "RoomReservation" ? (
                      <div className="notification-actions">
                        {notification.relatedEntity?.entityType === "RoomReservation" ? (
                          <Link
                            className="notification-read-action action-text-button"
                            to={
                              ["COORDINATOR", "ADMINISTRATOR"].includes(user?.role) &&
                              (notification.type === "ROOM_RESERVATION_SUBMITTED" ||
                                String(notification.title || "").startsWith("Approved Room Reservation"))
                                ? "/room-reservations"
                                : "/my/room-reservations"
                            }
                          >
                            View reservation
                          </Link>
                        ) : null}
                        {!notification.isRead ? (
                          <button
                            className="notification-read-action action-text-button"
                            type="button"
                            onClick={() => handleMarkAsRead(notification._id)}
                            disabled={markingId === notification._id}
                          >
                            {markingId === notification._id ? "Marking…" : "Mark as read"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </section>
          ) : null}
        </div>
      </AdvisingDirectoryLayout>
    </div>
  );
}
