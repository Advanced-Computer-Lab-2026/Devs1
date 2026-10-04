import { NavLink } from "react-router-dom";

const ICONS = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="11" width="7" height="10" rx="1.5" /><rect x="3" y="13" width="7" height="8" rx="1.5" /></>,
  catalogue: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21z" /><path d="M4 5.5v13A2.5 2.5 0 0 1 6.5 16H20M8 7h8M8 10h6" /></>,
  offerings: <><path d="M4 7.5 12 3l8 4.5-8 4.5z" /><path d="m4 12 8 4.5 8-4.5M4 16.5 12 21l8-4.5" /></>,
  terms: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18M7 14h3M7 17h7" /></>,
  directory: <><circle cx="9" cy="8" r="3" /><path d="M3.5 20v-1.5A5.5 5.5 0 0 1 9 13h1M16 11a3 3 0 1 0-2.5-4.7M14 15h7M17.5 11.5v7" /></>,
  advising: <><path d="M5 4h14v17l-7-4-7 4z" /><path d="M8 9h8M8 12h6" /></>,
  schedule: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 17h3" /></>,
  history: <><path d="M4 5h16v16H4z" /><path d="M8 3v4M16 3v4M8 11h8M8 15h3M15 15h1" /></>,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 9h18M16 14h2M6 5V3h12v2" /></>,
};

function NavigationIcon({ name }) {
  return <svg className="navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}

export default function WorkspaceNavigation({ user, className = "" }) {
  const role = user?.role;
  const isAdministrator = role === "ADMINISTRATOR";
  const isAdvisingStaff = role === "ADVISOR" || role === "COORDINATOR";
  const isStudent = role === "STUDENT";

  const groups = [
    { label: "OVERVIEW", links: [{ to: "/home", label: "Dashboard", icon: "dashboard", end: true }] },
    isAdministrator ? {
      label: "ACADEMIC SETUP",
      links: [
        { to: "/courses", label: "Course catalogue", icon: "catalogue" },
        { to: "/admin/course-offerings", label: "Course offerings", icon: "offerings" },
        { to: "/admin/terms", label: "Terms & deadlines", icon: "terms" },
        { to: "/coordinator/students", label: "Student directory", icon: "directory" },
      ],
    } : null,
    isAdvisingStaff ? {
      label: "STUDENT SUPPORT",
      links: [
        ...(role === "COORDINATOR" ? [{ to: "/coordinator/students", label: "Student directory", icon: "directory" }] : []),
        { to: "/advising/students", label: "Advising workspace", icon: "advising" },
      ],
    } : null,
    isStudent ? {
      label: "MY UNIVERSITY",
      links: [
        { to: "/my/schedule", label: "My schedule", icon: "schedule" },
        { to: "/my/academic-history", label: "Grades & history", icon: "history" },
        { to: "/my/wallet", label: "Student wallet", icon: "wallet" },
      ],
    } : null,
  ];

  return (
    <nav className={`workspace-navigation ${className}`.trim()} aria-label="Main navigation">
      {groups.filter(Boolean).map((group) => (
        <div className="navigation-group" key={group.label}>
          <p className="navigation-group-label">{group.label}</p>
          {group.links.map(({ to, label, icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `workspace-nav-link${isActive ? " is-active" : ""}`}>
              <NavigationIcon name={icon} />
              <span>{label}</span>
              <span className="navigation-link-marker" aria-hidden="true" />
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}
