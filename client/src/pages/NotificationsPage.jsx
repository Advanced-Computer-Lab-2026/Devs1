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

const formatDate = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
  }).format(date);
};

const getNotificationCategory = (notification) => {
  const type = String(notification?.type || "").toUpperCase();
  const entityType = String(notification?.relatedEntity?.entityType || "");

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
  if (type.includes("ADVISOR") || entityType === "Student") return "Advising & Students";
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

const getNotificationAction = (notification, role) => {
  const entityType = notification?.relatedEntity?.entityType;
  const entityId = notification?.relatedEntity?.entityId
    ? encodeURIComponent(String(notification.relatedEntity.entityId))
    : "";
  const normalizedRole = String(role || "").toUpperCase();

  switch (entityType) {
    case "GraduationPlan":
      if (normalizedRole === "COORDINATOR") {
        return {
          to: entityId ? `/coordinator/graduation-plans/${entityId}` : "/coordinator/graduation-plans",
          label: "Review plan",
        };
      }
      if (normalizedRole === "ADVISOR") {
        return {
          to: entityId ? `/advising/graduation-plans/${entityId}` : "/advising/graduation-plans",
          label: "View plan",
        };
      }
      if (normalizedRole === "STUDENT") {
        return { to: "/my/graduation-plans-and-exit-exams", label: "View graduation plan" };
      }
      return null;

    case "ExitExamRequest":
      if (normalizedRole === "COORDINATOR") return { to: "/coordinator/graduation-plans", label: "Review requests" };
      if (normalizedRole === "ADVISOR") return { to: "/advising/graduation-plans", label: "View graduation plans" };
      if (normalizedRole === "STUDENT") return { to: "/my/graduation-plans-and-exit-exams", label: "View exit exams" };
      return null;

    case "FinancialRecord":
      if (normalizedRole === "COORDINATOR" || normalizedRole === "ADMINISTRATOR") {
        return {
          to: entityId ? `/financial-records/${entityId}` : "/financial-records",
          label: "View record",
        };
      }
      if (normalizedRole === "STUDENT") return { to: "/my/payment-history", label: "View payment history" };
      return null;

    case "ExtraHoursRequest":
      if (normalizedRole === "COORDINATOR") return { to: "/coordinator/extra-hours-requests", label: "Review request" };
      if (normalizedRole === "ADVISOR") return { to: "/advising/students", label: "View students" };
      if (normalizedRole === "STUDENT") return { to: "/my/extra-hours-requests", label: "View extra hours" };
      return null;

    case "MandatoryCourseRemovalRequest":
      if (normalizedRole === "COORDINATOR") {
        return { to: "/coordinator/mandatory-course-removal-requests", label: "Review request" };
      }
      if (normalizedRole === "ADVISOR") return { to: "/advising/students", label: "View students" };
      return null;

    case "SlotChangeRequest":
      if (normalizedRole === "COORDINATOR" || normalizedRole === "ADVISOR") {
        return { to: "/advising/slot-change-requests", label: "Review request" };
      }
      if (normalizedRole === "STUDENT") return { to: "/my/slot-change-requests", label: "View requests" };
      return null;

    case "WholeScheduleSwapRequest":
      if (normalizedRole === "STUDENT") return { to: "/schedule/swap-requests", label: "View swap requests" };
      return null;

    case "Schedule":
      if (normalizedRole === "STUDENT") return { to: "/my/schedule", label: "View schedule" };
      if (normalizedRole === "COORDINATOR" || normalizedRole === "ADVISOR") {
        return { to: normalizedRole === "COORDINATOR" ? "/coordinator/students" : "/advising/students", label: "View students" };
      }
      return null;

    case "Student":
      if (normalizedRole === "COORDINATOR" || normalizedRole === "ADVISOR") {
        return {
          to: entityId ? `/advising/students/${entityId}` : normalizedRole === "COORDINATOR" ? "/coordinator/students" : "/advising/students",
          label: "View student",
        };
      }
      if (normalizedRole === "ADMINISTRATOR") return { to: "/admin/students", label: "View students" };
      return null;

    case "CourseOffering":
      if (normalizedRole === "ADMINISTRATOR") {
        return {
          to: entityId ? `/admin/course-offerings/${entityId}` : "/admin/course-offerings",
          label: "View offering",
        };
      }
      return null;

    case "Course":
      return { to: "/courses", label: "View catalogue" };

    case "AcademicTerm":
      if (normalizedRole === "ADMINISTRATOR") return { to: "/admin/terms", label: "View terms" };
      return null;

    case "BachelorProject":
      if (normalizedRole === "ADMINISTRATOR") return { to: "/admin/bachelor-projects", label: "View projects" };
      return null;

    case "BachelorOffering":
      if (normalizedRole === "ADMINISTRATOR") return { to: "/admin/bachelor-offerings", label: "View offerings" };
      return null;

    default:
      return null;
  }
};

export default function NotificationsPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [markingId, setMarkingId] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");

  useEffect(() => {
    let cancelled = false;
    const key = `notifications:last-opened:${user?.id || user?._id || user?.email}`;
    localStorage.setItem(key, String(Date.now()));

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

  const handleMarkAllAsRead = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    setMessage("");

    try {
      await api.patch("/api/notifications/read-all");
      setNotifications((current) =>
        current.map((notification) =>
          notification.isRead ? notification : { ...notification, isRead: true }
        )
      );
      operationToast.success({
        key: "notifications-read-all",
        title: "All notifications marked as read",
        description: "Your unread count has been cleared.",
      });
    } catch (error) {
      const errorMessage = getApiErrorMessage(
        error,
        "Unable to mark all notifications as read."
      );
      setMessage(errorMessage);
      operationToast.error({
        key: "notifications-read-all",
        title: "Unable to mark all notifications as read",
        description: errorMessage,
      });
    } finally {
      setMarkingAll(false);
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

  const markAllAction = !loading && unreadCount > 0 ? (
    <button
      type="button"
      className="page-back-button notifications-mark-all action-text-button"
      onClick={handleMarkAllAsRead}
      disabled={markingAll}
      aria-label="Mark all notifications as read"
      title="Mark all read"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 6 7 17l-5-5" />
        <path d="m22 10-7.5 7.5L13 16" />
      </svg>
      <span className="notifications-mark-all-label">
        {markingAll ? "Marking…" : "Mark all read"}
      </span>
    </button>
  ) : null;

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
        filterAdjacentAction={markAllAction}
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
                const action = getNotificationAction(notification, user?.role);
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
                    {action || !notification.isRead ? (
                      <div className="notification-actions">
                        {action ? (
                          <Link className="notification-action-link" to={action.to}>
                            {action.label} <span aria-hidden="true">→</span>
                          </Link>
                        ) : null}
                        {!notification.isRead ? (
                          <button
                            className="notification-read-action action-text-button"
                            type="button"
                            onClick={() => handleMarkAsRead(notification._id)}
                            disabled={markingId === notification._id || markingAll}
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
