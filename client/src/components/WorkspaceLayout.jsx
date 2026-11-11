import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getMyNotifications } from "../api/notificationApi";
import { getApiErrorMessage } from "../api/authApi";
import GucBrand from "./GucBrand";
import UiIcon from "./UiIcon";
import HeaderPopover from "./HeaderPopover";
import { preloadWorkspaceLink } from "../app/workspacePreload";
const item = (label, to, icon) => ({ label, to, icon });
const roleLabels = { ADMINISTRATOR: "Administration", COORDINATOR: "Coordination", ADVISOR: "Academic advising", STUDENT: "Student portal" };
const notificationRows = (data) => {
  if (!Array.isArray(data?.notifications) || data.notifications.some(entry => !entry || typeof entry._id !== "string" || typeof entry.title !== "string" || typeof entry.message !== "string" || typeof entry.isRead !== "boolean")) throw new Error("Unable to load notifications. Please try again.");
  return data.notifications;
};
function NavigationEntry({ entry, directoryDetail, onNavigate }) {
  const content = <><UiIcon name={entry.icon} /><span>{entry.label}</span></>;
  if (directoryDetail && entry.to === "/coordinator/students") return <Link className="active" aria-current="page" to={entry.to} onClick={onNavigate}>{content}</Link>;
  return <NavLink to={entry.to} end={entry.to === "/home"} onClick={onNavigate}>{content}</NavLink>;
}
const navigation = (user) => {
  const common = [item("Notifications", "/notifications", "bell"), item("My profile", "/my/profile", "profile")];
  if (user.role === "ADMINISTRATOR") return [
    { label: "Administration", items: [item("Course offerings", "/admin/course-offerings", "calendar"), item("Course catalogue", "/courses", "book"), item("Academic terms", "/admin/terms", "calendar"), item("Students", "/admin/students", "users")] },
    { label: "Academic records", items: [item("Standard schedules", "/coordinator/standard-schedules", "calendar"), item("Bachelor projects", "/admin/bachelor-projects", "book"), item("Bachelor offerings", "/admin/bachelor-offerings", "calendar"), item("Financial records", "/financial-records", "wallet"), item("Processing history", "/schedule-history", "requests"), item("Schedule audit log", "/admin/schedule-history", "requests")] }, { label: "Account", items: common },
  ];
  if (user.role === "COORDINATOR") return [
    { label: "Academic coordination", items: [item("Overview", "/home", "home"), item("Students", "/coordinator/students", "users"), item("Advisor membership", "/coordinator/advisors", "users"), item("Pending work", "/coordinator/pending-work", "requests"), item("Standard schedules", "/coordinator/standard-schedules", "calendar"), item("Graduation plans", "/coordinator/graduation-plans", "book"), item("Processing history", "/schedule-history", "requests"), item("Schedule audit log", "/coordinator/schedule-history", "requests")] },
    { label: "Review requests", items: [item("Slot changes", "/advising/slot-change-requests", "requests"), item("Extra hours", "/coordinator/extra-hours-requests", "requests"), item("Course removals", "/coordinator/mandatory-course-removal-requests", "requests"), item("Financial records", "/financial-records", "wallet")] }, { label: "Account", items: common },
  ];
  if (user.role === "ADVISOR") return [
    { label: "Academic advising", items: [item("Overview", "/home", "home"), item("Advising students", "/advising/students", "users"), item("Slot-change requests", "/advising/slot-change-requests", "requests"), item("Graduation plans", "/advising/graduation-plans", "book")] }, { label: "Account", items: common },
  ];
  const advising = user.studentType === "ADVISING";
  return [
    { label: "My studies", items: [item("Overview", "/home", "home"), item("My schedule", "/my/schedule", "calendar"), ...(advising ? [item("Preferences", "/my/scheduling-preferences", "requests"), item("Academic history", "/my/academic-history", "book"), item("Slot-change requests", "/my/slot-change-requests", "requests")] : [])] },
    ...(advising ? [{ label: "Graduation", items: [item("Graduation plans", "/my/graduation-plans", "book"), item("Exit-exam requests", "/my/exit-exam-requests", "requests")] }, { label: "Payments & requests", items: [item("Extra-hours requests", "/my/extra-hours-requests", "requests"), item("My wallet", "/my/wallet", "wallet"), item("Payment history", "/my/payment-history", "wallet")] }] : user.studentType === "NORMAL" && user.scheduleStatus === "PROCESSED" ? [{ label: "Schedule changes", items: [item("Available groups", "/schedule/swap-groups", "users"), item("Swap requests", "/schedule/swap-requests", "requests")] }] : []),
    { label: "Account", items: common },
  ];
};


export default function WorkspaceLayout({ theme, setTheme, children }) {
  const { user, isAuthenticated, logout, studentProfile, refreshStudentProfile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const previousPath = useRef(location.pathname);
  const [loggingOut, setLoggingOut] = useState(false);
  const [notifications, setNotifications] = useState(null);
  const [notificationError, setNotificationError] = useState("");
  const notificationBusy = useRef(false);
  const notificationUserKey = user?.id || user?._id || user?.email;
  const notificationSeenKey = `notifications:last-opened:${notificationUserKey}`;
  const [lastOpened, setLastOpened] = useState(() => typeof window === "undefined" ? 0 : Number(window.localStorage?.getItem(notificationSeenKey) || 0));
  useEffect(() => {
    const onSeen = event => {
      if (event.detail?.userKey === notificationUserKey) setLastOpened(Number(event.detail.viewedAt) || 0);
    };
    const onStorage = event => {
      if (event.key === notificationSeenKey) setLastOpened(Number(event.newValue) || 0);
    };
    window.addEventListener("guc:notifications-seen", onSeen);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("guc:notifications-seen", onSeen); window.removeEventListener("storage", onStorage); };
  }, [notificationUserKey, notificationSeenKey]);
  useEffect(() => {
    if (!isAuthenticated || !user) return undefined;
    let cancelled = false;
    getMyNotifications().then(({ data }) => { if (!cancelled) setNotifications(notificationRows(data)); })
      .catch(() => { /* Opening the preview exposes its retry action. */ });
    return () => { cancelled = true; };
  }, [isAuthenticated, user]);
  useEffect(() => {
    if (previousPath.current !== location.pathname && location.pathname === "/home" && user?.role === "STUDENT") refreshStudentProfile();
    previousPath.current = location.pathname;
  }, [location.pathname, user?.role, refreshStudentProfile]);
  if (!isAuthenticated || ["/login", "/forgot-password", "/reset-password"].includes(location.pathname)) return children;
  const groups = navigation({ ...user, studentType: studentProfile?.student?.studentType || user.studentType, scheduleStatus: studentProfile?.student?.scheduleStatus }).filter(group => group.label !== "Account");
  const browseGroups = groups.map((group, index) => user.role === "ADMINISTRATOR" && index === 0
    ? { ...group, items: [item("Overview", "/home", "home"), ...group.items] } : group);
  const entries = browseGroups.flatMap(group => group.items);
  const directoryDetail = user.role === "COORDINATOR" && location.pathname.startsWith("/advising/students/");
  const current = entries.filter(entry => location.pathname === entry.to || location.pathname.startsWith(`${entry.to}/`)).sort((a,b) => b.to.length - a.to.length)[0];
  const initials = (user.fullName || "Campus User").split(" ").filter(Boolean).slice(0, 2).map(name => name[0]).join("");
  const hasNewNotifications = notifications?.some(entry => Date.parse(entry.createdAt) > lastOpened);
  const handleLogout = async () => {
    setLoggingOut(true);
    try { await logout(); } catch { /* Local session is cleared by AuthProvider. */ }
    finally { navigate("/login", { replace: true }); setLoggingOut(false); }
  };
  const loadNotifications = async () => {
    if (notificationBusy.current) return;
    notificationBusy.current = true;
    setNotificationError("");
    try { const { data } = await getMyNotifications(); setNotifications(notificationRows(data)); }
    catch (error) { setNotificationError(getApiErrorMessage(error, "Unable to load notifications.")); }
    finally { notificationBusy.current = false; }
  };
  return <div className={`workspace-frame workspace-v3 role-${user.role.toLowerCase()}`}
    onPointerOverCapture={event => { if (event.pointerType === "mouse") preloadWorkspaceLink(event); }}
    onFocusCapture={preloadWorkspaceLink}>
    <a className="skip-link" href="#workspace-content">Skip to content</a>
    <div className="workspace-main">
      <header className="workspace-topbar">
        <Link className="workspace-brand" to="/home" aria-label="Veyra Campus home"><GucBrand compact /></Link>
        <HeaderPopover key={`browse-${location.pathname}`} className={`workspace-launcher workspace-groups-${browseGroups.length}`} label="Browse workspace" keepMounted trigger={<><UiIcon name="apps" size={18} /><span>Browse workspace</span><span className="workspace-browse-caret" aria-hidden="true">⌄</span></>}>
          <div className="workspace-launcher-heading"><strong>Workspace pages</strong><span>{roleLabels[user.role]}</span></div>
          <nav className="workspace-launcher-grid" aria-label="Main navigation" id="workspace-navigation">
            {browseGroups.map(group => <section className="workspace-launcher-group" key={group.label} aria-label={group.label}>
              <h2>{group.label}</h2>
              {group.items.map(entry => <NavigationEntry key={entry.to} entry={entry} directoryDetail={directoryDetail} />)}
            </section>)}
          </nav>
        </HeaderPopover>
        <span className="workspace-current-page">{directoryDetail ? "Students" : current?.label || roleLabels[user.role]}</span>
        <div className="workspace-tools">
          <button className="theme-switch" type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}><UiIcon name={theme === "dark" ? "sun" : "moon"} size={19} /></button>
          <HeaderPopover key={`notifications-${location.pathname}-${user.id}`} className="notification-popover" label="Notifications" trigger={<><UiIcon name="bell" />{hasNewNotifications && <span className="notification-unread" aria-label="New notifications" />}</>} onOpen={loadNotifications}>
            <div className="header-popover-title"><strong>Notifications</strong><Link to="/notifications">All notifications <UiIcon name="arrow" size={15} /></Link></div>
            {notificationError ? <div className="header-preview-message" role="alert"><p>{notificationError}</p><button className="text-link" type="button" onClick={loadNotifications}>Try again</button></div> : notifications === null ? <p className="header-preview-message" role="status">Loading notifications…</p> : notifications.length === 0 ? <div className="header-preview-message"><UiIcon name="bell" size={26} /><strong>You’re all caught up</strong><p>Your updates will appear here.</p></div> : <ul className="notification-preview-list">{notifications.slice(0,3).map(entry => <li key={entry._id} className={entry.isRead ? "" : "is-unread"}><Link to="/notifications"><strong>{entry.title || "Academic update"}</strong><p>{entry.message}</p><small>{entry.createdAt ? new Date(entry.createdAt).toLocaleDateString(undefined,{day:"numeric",month:"short"}) : ""}</small></Link></li>)}</ul>}
          </HeaderPopover>
          <HeaderPopover key={`profile-${location.pathname}`} className="profile-popover" label="Profile and account" trigger={<span className="account-avatar" aria-hidden="true">{initials}</span>}>
            <div className="profile-preview"><span className="account-avatar" aria-hidden="true">{initials}</span><div><strong>{user.fullName}</strong><span>{roleLabels[user.role]}</span><small>{user.email}</small></div></div>
            <Link className="account-menu-link" to="/my/profile"><UiIcon name="profile" size={18} />My profile<UiIcon name="arrow" size={16} /></Link>
            <button type="button" className="account-menu-link workspace-signout" disabled={loggingOut} onClick={handleLogout}><UiIcon name="logout" size={18} />{loggingOut ? "Signing out…" : "Log out"}</button>
          </HeaderPopover>
        </div>
      </header>
      <div id="workspace-content" className="workspace-content" tabIndex={-1}>{children}</div>
      <footer className="workspace-footer"><span>Veyra software · Campus</span><span>A clearer semester.</span></footer>
    </div>
  </div>;
}
