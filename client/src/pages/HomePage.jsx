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
    <main className="home-shell standard-student-home">
      <header className="home-header standard-student-header">
        <button className={`primary-button logout-button${loading ? " loading-button" : ""}`} type="button" onClick={handleLogout} disabled={loading}>
          <span aria-hidden="true">←</span>{loading ? "Logging out..." : "Log out"}
        </button>
        <Link className="standard-student-bell" to="/notifications" aria-label={`${newNotificationCount} new notifications`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
          {newNotificationCount > 0 ? <span className="standard-student-bell-count">{newNotificationCount > 99 ? "99+" : newNotificationCount}</span> : null}
        </Link>
        <Link className="home-brand" to="/home" aria-label="Home">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </Link>
      </header>

      <section className="home-content standard-student-content">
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
