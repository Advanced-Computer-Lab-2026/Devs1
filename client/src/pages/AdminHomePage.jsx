import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getApiErrorMessage } from "../api/authApi";
import {
  getMyNotifications,
  markNotificationAsRead,
} from "../api/notificationApi";
import "./adminHome.css";

/* ── SVG icon helper (matching the mockup's icon set) ────────────────────── */

const iconPaths = {
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M16 3v4M8 3v4M3 11h18" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  document: (
    <>
      <path d="M6 2h8l4 4v16H6z" />
      <path d="M14 2v5h5M9 12h6M9 16h6" />
    </>
  ),
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h14V10M9 20v-6h6v6" />
    </>
  ),
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  spark: (
    <path d="m12 3 1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5L12 3Z" />
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 8V3" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6M16 11h6" />
    </>
  ),
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </>
  ),
};

function Icon({ name, size = 18 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {iconPaths[name]}
    </svg>
  );
}

const formatNotificationDate = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

/* ── Quick action items (admin-specific) ─────────────────────────────────── */
const quickActions = [
  {
    label: "Financial records",
    desc: "Search extra-hours financial records",
    to: "/financial-records",
    icon: "document",
  },
  {
    label: "Course offerings",
    desc: "Create and manage offerings",
    to: "/admin/course-offerings",
    icon: "plus",
    primary: true,
  },
  {
    label: "Academic terms",
    desc: "Manage terms & deadlines",
    to: "/admin/terms",
    icon: "calendar",
  },
  {
    label: "Student directory",
    desc: "Search & manage students",
    to: "/admin/students",
    icon: "users",
  },
  // Requirement 123: processing and reopening history of advising schedules.
  {
    label: "Schedule history",
    desc: "Processed & reopened schedules",
    to: "/schedule-history",
    icon: "document",
  },
  {
    label: "Course catalogue",
    desc: "Browse the full catalogue",
    to: "/courses",
    icon: "document",
  },
  {
    label: "Bachelor catalogue",
    desc: "Projects, supervisors & majors",
    to: "/admin/bachelor-projects",
    icon: "document",
  },
  {
    label: "Schedule history",
    desc: "Audit processing & reopening actions",
    to: "/admin/schedule-history",
    icon: "clock",
  },
  {
    label: "Bachelor offerings",
    desc: "Offer projects & set meetings",
    to: "/admin/bachelor-offerings",
    icon: "calendar",
  },
];

/* ── Main admin dashboard ────────────────────────────────────────────────── */

export default function AdminHomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationsError, setNotificationsError] = useState("");
  const [markingNotificationId, setMarkingNotificationId] = useState(null);
  const [activeView, setActiveView] = useState("Dashboard");

  useEffect(() => {
    let cancelled = false;

    getMyNotifications()
      .then(({ data }) => {
        if (!cancelled) setNotifications(data.notifications);
      })
      .catch((error) => {
        if (!cancelled) {
          setNotificationsError(
            getApiErrorMessage(error, "Unable to load your notifications.")
          );
        }
      })
      .finally(() => {
        if (!cancelled) setNotificationsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleMarkNotificationAsRead = async (notificationId) => {
    setMarkingNotificationId(notificationId);
    setNotificationsError("");

    try {
      await markNotificationAsRead(notificationId);
      setNotifications((current) =>
        current.map((notification) =>
          notification._id === notificationId
            ? { ...notification, isRead: true }
            : notification
        )
      );
    } catch (error) {
      setNotificationsError(
        getApiErrorMessage(error, "Unable to mark the notification as read.")
      );
    } finally {
      setMarkingNotificationId(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const firstName = user?.fullName?.split(" ")[0] || "Admin";
  const initials =
    user?.fullName
      ?.split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "AD";
  const unreadNotificationCount = notifications.filter(
    (notification) => !notification.isRead
  ).length;

  // Current date helpers
  const now = new Date();
  const dayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  const monthNames = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
  const todayLabel = `${dayNames[now.getDay()]}, ${monthNames[now.getMonth()]} ${now.getDate()}`;

  // Week day labels for the calendar strip
  const dayOfWeek = now.getDay(); // 0=Sun
  // Get Monday of this week
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((dayOfWeek + 6) % 7));
  const weekDays = ["M", "T", "W", "T", "F"].map((label, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return {
      label,
      date: d.getDate(),
      isToday: d.toDateString() === now.toDateString(),
    };
  });

  return (
    <div className="admin-home-page page">
      <main className="dashboard-shell">
        {/* ── Greeting card (top-left) ──────────────────────────────────── */}
        <section className="greeting-card">
          <div className="greeting-container">
            <div className="greeting-top-row">
              <div className="greeting-notch-wrapper">
                <div className="padder-greeting">
                  <div className="greeting-notch">
                    <span>Welcome back,</span>
                    <strong>{firstName}</strong>
                  </div>
                </div>
              </div>
              <div className="greeting-empty" aria-hidden="true" />
            </div>
            <div className="greeting-body">
              <span className="date-label">{todayLabel}</span>
              <h1>Ready to manage your campus?</h1>
              <p>
                Your administration dashboard is set. Jump into any area to get started.
              </p>
              <div className="weekly-streak">
                <div className="streak-icon">
                  <Icon name="spark" />
                </div>
                <div>
                  <strong>System active</strong>
                  <span>All services running</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Center panel (assessment area) ────────────────────────────── */}
        <section className="assessment-panel panel">
          <div className="assessment-top-row">
            <div className="empty-space-assessment-left">
              <span className="kicker">YOUR WORKSPACE</span>
            </div>
            <div className="assessment-notch-wrapper">
              <div className="padder-assessment">
                <div className="view-switcher" aria-label="Dashboard sections">
                  {["Dashboard", "Accounts", "Terms", "Offerings", "Catalogue"].map(
                    (item) => (
                      <button
                        className={activeView === item ? "active" : ""}
                        onClick={() => {
                          setActiveView(item);
                          if (item === "Terms") navigate("/admin/terms");
                          if (item === "Offerings") navigate("/admin/course-offerings");
                          if (item === "Catalogue") navigate("/courses");
                          if (item === "Accounts") navigate("/admin/students");
                        }}
                        key={item}
                      >
                        {item}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
            <div className="empty-space-assessment-right">
              <button className="search-button" aria-label="Search">
                <Icon name="search" />
              </button>
            </div>
          </div>

          <div className="assessment-header">
            <div>
              <h1>Admin overview</h1>
            </div>
          </div>

          {/* Featured card */}
          <article className="featured-assessment">
            <div className="featured-top">
              <span className="featured-icon">
                <Icon name="target" />
              </span>
              <span className="status-pill">ACTIVE</span>
              <button
                aria-label="Open course offerings"
                onClick={() => navigate("/admin/course-offerings")}
              >
                <Icon name="arrow" />
              </button>
            </div>
            <div className="featured-copy">
              <span>COURSE OFFERINGS</span>
              <h3>Manage Offerings</h3>
              <p>
                Create, edit, and publish course offerings for current and upcoming academic terms.
              </p>
            </div>
            <div className="featured-progress">
              <div>
                <span>Platform ready</span>
                <strong>100%</strong>
              </div>
              <div className="progress-track">
                <i style={{ width: "100%" }} />
              </div>
            </div>
          </article>

          {/* Quick-nav rows */}
          <div className="assessment-list-header">
            <span>Jump to a section</span>
            <button onClick={() => navigate("/admin/course-offerings")}>
              View all <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="assessment-list">
            <button
              className="assessment-row"
              onClick={() => navigate("/admin/terms")}
            >
              <span className="row-icon accent">
                <Icon name="spark" />
              </span>
              <span className="row-copy">
                <strong>Academic Terms</strong>
                <small>Terms & deadlines</small>
              </span>
              <span className="row-progress">
                <i style={{ width: "100%" }} />
              </span>
              <span className="row-due">
                <small>Status</small>
                <strong>Active</strong>
              </span>
              <Icon name="chevron" />
            </button>
            <button
              className="assessment-row"
              onClick={() => navigate("/admin/students")}
            >
              <span className="row-icon">
                <Icon name="users" />
              </span>
              <span className="row-copy">
                <strong>Student Directory</strong>
                <small>All students</small>
              </span>
              <span className="row-progress">
                <i style={{ width: "75%" }} />
              </span>
              <span className="row-due">
                <small>Status</small>
                <strong>Active</strong>
              </span>
              <Icon name="chevron" />
            </button>
            <button
              className="assessment-row"
              onClick={() => navigate("/courses")}
            >
              <span className="row-icon">
                <Icon name="document" />
              </span>
              <span className="row-copy">
                <strong>Course Catalogue</strong>
                <small>All courses</small>
              </span>
              <span className="row-progress">
                <i style={{ width: "60%" }} />
              </span>
              <span className="row-due">
                <small>Status</small>
                <strong>Active</strong>
              </span>
              <Icon name="chevron" />
            </button>
          </div>
        </section>

        {/* ── Calendar panel (top-right) ────────────────────────────────── */}
        <section className="calendar-panel panel">
          <div className="calendar-container">
            <div className="calendar-top-row">
              <div className="calendar-empty" aria-hidden="true">
                <div className="section-heading">
                  <div>
                    <h1>Upcoming</h1>
                  </div>
                  <button aria-label="Open calendar">
                    <Icon name="calendar" />
                  </button>
                </div>
              </div>
              <div className="profile-notch-wrapper">
                <div className="padder-profile">
                  <div className="profile-notch">
                    <button
                      className="avatar-button-bell"
                      aria-label="Notifications"
                      aria-expanded={notificationsOpen}
                      aria-controls="admin-notifications-dropdown"
                      onClick={() => {
                        setProfileOpen(false);
                        setNotificationsOpen((open) => !open);
                      }}
                    >
                      <Icon name="bell" />
                      {unreadNotificationCount > 0 ? (
                        <span className="notification-count">
                          {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                        </span>
                      ) : null}
                    </button>
                    <button
                      className="avatar-button"
                      onClick={() => {
                        setNotificationsOpen(false);
                        setProfileOpen(!profileOpen);
                      }}
                      aria-label="Open profile"
                    >
                      {initials}
                    </button>
                  </div>
                </div>
                {notificationsOpen ? (
                  <section
                    className="notification-dropdown"
                    id="admin-notifications-dropdown"
                    aria-label="Your notifications"
                  >
                    <div className="notification-dropdown-header">
                      <strong>Notifications</strong>
                      <span>{unreadNotificationCount} unread</span>
                    </div>
                    {notificationsError ? (
                      <p className="notification-dropdown-error" role="alert">
                        {notificationsError}
                      </p>
                    ) : null}
                    {notificationsLoading ? (
                      <p className="notification-dropdown-empty" role="status">
                        Loading notifications...
                      </p>
                    ) : notifications.length === 0 && !notificationsError ? (
                      <p className="notification-dropdown-empty">
                        You have no notifications.
                      </p>
                    ) : (
                      <div className="notification-dropdown-list">
                        {notifications.map((notification) => (
                          <article
                            className={`notification-dropdown-item${notification.isRead ? " is-read" : " is-unread"}`}
                            key={notification._id}
                          >
                            <div className="notification-dropdown-item-heading">
                              <strong>{notification.title}</strong>
                              <span>{notification.isRead ? "Read" : "Unread"}</span>
                            </div>
                            <p>{notification.message}</p>
                            <small>
                              {notification.type} · {formatNotificationDate(notification.createdAt)}
                            </small>
                            {!notification.isRead ? (
                              <button
                                className="notification-mark-read"
                                type="button"
                                onClick={() =>
                                  handleMarkNotificationAsRead(notification._id)
                                }
                                disabled={markingNotificationId === notification._id}
                              >
                                {markingNotificationId === notification._id
                                  ? "Marking..."
                                  : "Mark as read"}
                              </button>
                            ) : null}
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                ) : null}
                {/* Profile dropdown */}
                {profileOpen && (
                  <div className="profile-dropdown">
                    <div className="profile-dropdown-user">
                      <strong>{user?.fullName}</strong>
                      <span>{user?.email}</span>
                    </div>
                    <div className="profile-dropdown-links">
                      <Link className="profile-dropdown-link" to="/my/profile">
                        My Profile <Icon name="chevron" size={14} />
                      </Link>
                      <Link className="profile-dropdown-link" to="/notifications">
                        Notifications <Icon name="chevron" size={14} />
                      </Link>
                      <Link className="profile-dropdown-link" to="/admin/course-offerings">
                        Course Offerings <Icon name="chevron" size={14} />
                      </Link>
                      <Link className="profile-dropdown-link" to="/admin/terms">
                        Academic Terms <Icon name="chevron" size={14} />
                      </Link>
                      <Link className="profile-dropdown-link" to="/courses">
                        Course Catalogue <Icon name="chevron" size={14} />
                      </Link>
                    </div>
                    <button
                      className="profile-dropdown-logout"
                      onClick={handleLogout}
                    >
                      <Icon name="logout" size={16} /> Log out
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="calendar-body">
              <div className="calendar-days">
                {weekDays.map((day, index) => (
                  <span
                    className={day.isToday ? "today" : ""}
                    key={`${day.label}-${index}`}
                  >
                    <small>{day.label}</small>
                    <strong>{day.date}</strong>
                  </span>
                ))}
              </div>
              <div className="due-item">
                <i />
                <div>
                  <strong>Course Offerings</strong>
                  <span>Review pending · Today</span>
                </div>
                <Icon name="chevron" />
              </div>
              <div className="due-item muted">
                <i />
                <div>
                  <strong>Term Configuration</strong>
                  <span>Upcoming deadlines</span>
                </div>
                <Icon name="chevron" />
              </div>
            </div>
          </div>
        </section>

        {/* ── Quick actions (bottom-left) ───────────────────────────────── */}
        <section className="quick-actions panel">
          <div className="section-heading">
            <div>
              <span className="kicker">QUICK START</span>
              <h2>What would you like to do?</h2>
            </div>
          </div>
          {quickActions.map((action) => (
            <Link
              className={`quick-action${action.primary ? " primary-action" : ""}`}
              to={action.to}
              key={action.to}
            >
              <span>
                <Icon name={action.icon} />
              </span>
              <div>
                <strong>{action.label}</strong>
                <small>{action.desc}</small>
              </div>
              <Icon name="chevron" />
            </Link>
          ))}
        </section>

        {/* ── Insights panel (bottom-right) ─────────────────────────────── */}
        <section className="insights-panel panel">
          <div className="section-heading">
            <div>
              <span className="kicker">SYSTEM STATUS</span>
              <h1>Overview</h1>
            </div>
            <span className="score">
              <Icon name="check" size={20} />
            </span>
          </div>
          <div className="skill-orbit">
            <div className="orbit-ring">
              <span>
                <strong>OK</strong>
                <small>all systems</small>
              </span>
            </div>
          </div>
          <div className="skill-bars">
            <div>
              <span>Offerings</span>
              <i>
                <b style={{ width: "88%" }} />
              </i>
              <strong>88</strong>
            </div>
            <div>
              <span>Terms</span>
              <i>
                <b style={{ width: "76%" }} />
              </i>
              <strong>76</strong>
            </div>
            <div>
              <span>Students</span>
              <i>
                <b style={{ width: "81%" }} />
              </i>
              <strong>81</strong>
            </div>
          </div>
          <button
            className="insight-link"
            onClick={() => navigate("/admin/course-offerings")}
          >
            Go to offerings <Icon name="arrow" />
          </button>
        </section>
      </main>

    </div>
  );
}
