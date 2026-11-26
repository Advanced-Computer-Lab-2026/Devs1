import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import DashboardNotifications from "./DashboardNotifications";
import ActivateUserModal from "./ActivateUserModal";
import "./adminHome.css";

/* ── SVG icon helper (matching the mockup's icon set) ────────────────────── */

const iconPaths = {
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M16 3v4M8 3v4M3 11h18" />
    </>
  ),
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
  plus: <path d="M12 5v14M5 12h14" />,
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6M16 11h6" />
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

const academicActions = [
  {
    label: "Academic Terms",
    desc: "Manage terms & deadlines",
    to: "/admin/terms",
    icon: "calendar",
  },
  {
    label: "Course Catalogue",
    desc: "Browse the full catalogue",
    to: "/courses",
    icon: "document",
  },
  {
    label: "Course Offerings",
    desc: "Create and manage offerings",
    to: "/admin/course-offerings",
    icon: "plus",
    primary: true,
  },
];

const bachelorActions = [
  {
    label: "Bachelor Catalogue",
    desc: "Projects, supervisors & majors",
    to: "/admin/bachelor-projects",
    icon: "document",
  },
  {
    label: "Bachelor Offerings",
    desc: "Offer projects & set meetings",
    to: "/admin/bachelor-offerings",
    icon: "calendar",
  },
];

const studentActions = [
  {
    label: "Student Directory",
    desc: "Search & manage students",
    to: "/admin/students",
    icon: "users",
  },
  {
    label: "Financial Records",
    desc: "Search extra-hours financial records",
    to: "/financial-records",
    icon: "document",
  },
];

const scheduleActions = [
  {
    label: "Schedule Activity History",
    desc: "Audit processing & reopening actions",
    to: "/admin/schedule-history",
    icon: "clock",
  },
];

const navigationGroups = [
  { label: "Academic", links: academicActions },
  { label: "Bachelor", links: bachelorActions },
  { label: "Students", links: studentActions },
];

function AdminActionGroup({ title, actions, className = "", children }) {
  return (
    <section className={`admin-action-group ${className}`} aria-label={title}>
      <h2>{title}</h2>
      {children}
      {actions.map((action) => (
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
  );
}

/* ── Main admin dashboard ────────────────────────────────────────────────── */

export default function AdminHomePage({ user, onLogout, loggingOut }) {
  const [activatingUser, setActivatingUser] = useState(false);
  const dashboardRef = useRef(null);
  const navigationRef = useRef(null);

  useEffect(() => {
    const navigation = navigationRef.current;
    const closeOutsideMenu = (event) => {
      const openMenu = navigation.querySelector("details[open]");
      if (openMenu && !openMenu.contains(event.target)) openMenu.open = false;
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      const openMenu = navigation.querySelector("details[open]");
      if (!openMenu) return;
      event.stopPropagation();
      openMenu.open = false;
      openMenu.querySelector("summary").focus();
    };

    document.addEventListener("pointerdown", closeOutsideMenu);
    document.addEventListener("focusin", closeOutsideMenu);
    navigation.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutsideMenu);
      document.removeEventListener("focusin", closeOutsideMenu);
      navigation.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  useLayoutEffect(() => {
    const dashboard = dashboardRef.current;
    const navigation = navigationRef.current;
    const matchNavigationHeight = () => {
      dashboard.style.setProperty("--dashboard-control-height", `${navigation.getBoundingClientRect().height}px`);
    };

    matchNavigationHeight();
    const observer = new ResizeObserver(matchNavigationHeight);
    observer.observe(navigation, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  const firstName = user?.fullName?.split(" ")[0] || "Admin";
  const initials =
    user?.fullName
      ?.split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "AD";

  return (
    <div className="admin-home-page page">
      <main className="dashboard-shell" ref={dashboardRef}>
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
            <AdminActionGroup title="Bachelor Management" actions={bachelorActions} className="greeting-body" />
          </div>
        </section>

        <section className="assessment-panel panel">
          <div className="assessment-top-row">
            <div className="empty-space-assessment-left" aria-hidden="true" />
            <div className="assessment-notch-wrapper">
              <div className="padder-assessment">
                <nav className="view-switcher" aria-label="Admin pages" ref={navigationRef}>
                  <NavLink className="admin-nav-item" to="/home" end>Home</NavLink>
                  {navigationGroups.map(({ label, links }) => (
                    <details className="admin-nav-group" key={label} name="admin-navigation">
                      <summary className="admin-nav-item">
                        {label}
                        <Icon name="chevron" size={12} />
                      </summary>
                      <ul className="admin-nav-dropdown">
                        {links.map(({ label: linkLabel, navigationLabel = linkLabel, to }) => (
                          <li key={to}><Link to={to}>{navigationLabel}</Link></li>
                        ))}
                      </ul>
                    </details>
                  ))}
                  <NavLink className="admin-nav-item" to="/admin/schedule-history">Schedule History</NavLink>
                </nav>
              </div>
            </div>
            <div className="empty-space-assessment-right" aria-hidden="true" />
          </div>
          <AdminActionGroup title="Academic Management" actions={academicActions} />
        </section>

        <DashboardNotifications
          initials={initials}
          onLogout={onLogout}
          loggingOut={loggingOut}
        />

        <AdminActionGroup title="Student Management" actions={studentActions} className="quick-actions panel">
          <button type="button" className="quick-action" onClick={() => setActivatingUser(true)}>
            <span><Icon name="users" /></span>
            <div><strong>Activate / deactivate user</strong><small>Find an account by GUC email</small></div>
            <Icon name="chevron" />
          </button>
        </AdminActionGroup>
        <AdminActionGroup title="Scheduling" actions={scheduleActions} className="insights-panel panel" />
      </main>
      {activatingUser && <ActivateUserModal onClose={() => setActivatingUser(false)} />}

    </div>
  );
}
