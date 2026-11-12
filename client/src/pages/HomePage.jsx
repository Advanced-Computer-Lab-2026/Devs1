import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getMyProfile } from "../api/profileApi";
import { useAuth } from "../context/useAuth";
import AdminHomePage from "./AdminHomePage";
import AdvisingStudentHomePage from "./AdvisingStudentHomePage";
import AdvisorHomePage from "./AdvisorHomePage";
import CoordinatorHomePage from "./CoordinatorHomePage";
import BrandMark from "../components/BrandMark";
import api from "../api/axios";

export default function HomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [studentType, setStudentType] = useState(user?.studentType || null);
  const [newNotificationCount, setNewNotificationCount] = useState(0);
  const isAdvisingStudent = user.role === "STUDENT" && (user.studentType || studentType) === "ADVISING";

  useEffect(() => {
    if (user?.role === "STUDENT" && !user?.studentType) {
      getMyProfile()
        .then((res) => {
          const type = res?.data?.student?.studentType;
          if (type) setStudentType(type);
        })
        .catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    if (isAdvisingStudent) return;
    const key = `notifications:last-opened:${user?.id || user?._id || user?.email}`;
    const lastOpened = Number(localStorage.getItem(key) || 0);
    api.get("/api/notifications").then(({ data }) => {
      setNewNotificationCount((data.notifications || []).filter((notification) =>
        new Date(notification.createdAt).getTime() > lastOpened
      ).length);
    }).catch(() => {});
  }, [user, isAdvisingStudent]);

  const isAdministrator = user.role === "ADMINISTRATOR";
  const isAdvisor = user.role === "ADVISOR";
  const isCoordinator = user.role === "COORDINATOR";
  const isStudent = user.role === "STUDENT";

  const handleLogout = async () => {
    setLoading(true);
    await logout();
    navigate("/login", { replace: true });
  };

  if (isAdvisingStudent) return <AdvisingStudentHomePage user={user} onLogout={handleLogout} loggingOut={loading} />;
  if (isAdministrator) return <AdminHomePage />;
  if (isAdvisor) return <AdvisorHomePage newNotificationCount={newNotificationCount} />;
  if (isCoordinator) return <CoordinatorHomePage newNotificationCount={newNotificationCount} />;

  return (
    <main className="home-shell">
      <header className="home-header">
        <button className={`primary-button logout-button${loading ? " loading-button" : ""}`} type="button" onClick={handleLogout} disabled={loading}>
          <span aria-hidden="true">←</span>{loading ? "Logging out..." : "Log out"}
        </button>
        <Link to="/notifications" aria-label={`${newNotificationCount} new notifications`} style={{ position: "relative", fontSize: "1.5rem", textDecoration: "none" }}>
          <span aria-hidden="true">🔔</span>
          {newNotificationCount > 0 ? <span style={{ position: "absolute", top: "-0.55rem", right: "-0.75rem", minWidth: "1.25rem", height: "1.25rem", padding: "0 0.25rem", borderRadius: "999px", background: "#b42318", color: "white", fontSize: "0.75rem", lineHeight: "1.25rem", textAlign: "center" }}>{newNotificationCount > 99 ? "99+" : newNotificationCount}</span> : null}
        </Link>
        <Link className="home-brand" to="/home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
      </header>

      <section className="home-content">
        <p className="kicker">YOUR CAMPUS AT A GLANCE</p>
        <h1>Welcome, {user.fullName.split(" ")[0]}.</h1>
        <p className="home-intro">Your account is ready. More of your university workspace will appear here as you move through the system.</p>
        <div className="identity-card"><div className="avatar">{user.fullName.charAt(0)}</div><div><p className="identity-name">{user.fullName}</p><p className="identity-email">{user.email}</p></div></div>
        <div className="admin-action-card"><div><h3>My Profile</h3><p>View your account information and role-specific details.</p></div><Link to="/my/profile" className="admin-nav-button">View Profile <span>→</span></Link></div>
        <div className="admin-action-card"><div><h3>My Notifications</h3><p>View your in-app notifications and mark them as read.</p></div><Link to="/notifications" className="admin-nav-button">View Notifications <span>→</span></Link></div>
        {isStudent && <div className="admin-action-card"><div><h3>My Academic History</h3><p>Review your completed courses and grades, current courses and remaining courses, and download your transcript as a PDF.</p></div><Link to="/my/academic-history" className="admin-nav-button">View History <span>→</span></Link></div>}
        {isStudent && <div className="admin-action-card"><div><h3>My Schedule</h3><p>View your current weekly schedule including course times, locations, and days off.</p></div><Link to="/my/schedule" className="admin-nav-button">View Schedule <span>→</span></Link></div>}
      </section>
    </main>
  );
}
