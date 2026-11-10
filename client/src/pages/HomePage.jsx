import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getMyProfile } from "../api/profileApi";
import { useAuth } from "../context/useAuth";
import AdminHomePage from "./AdminHomePage";
import BrandMark from "../components/BrandMark";
import api from "../api/axios";

export default function HomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [studentType, setStudentType] = useState(user?.studentType || null);
  const [newNotificationCount, setNewNotificationCount] = useState(0);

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
    const key = `notifications:last-opened:${user?.id || user?._id || user?.email}`;
    const lastOpened = Number(localStorage.getItem(key) || 0);
    api.get("/api/notifications").then(({ data }) => {
      setNewNotificationCount((data.notifications || []).filter((notification) =>
        new Date(notification.createdAt).getTime() > lastOpened
      ).length);
    }).catch(() => {});
  }, [user]);

  const effectiveStudentType = user?.studentType || studentType;
  const isAdministrator = user.role === "ADMINISTRATOR";
  const isAdvisingStaff = user.role === "ADVISOR" || user.role === "COORDINATOR";
  const isAdvisor = user.role === "ADVISOR";
  const isCoordinator = user.role === "COORDINATOR";
  const isStudent = user.role === "STUDENT";

  const handleLogout = async () => {
    setLoading(true);
    await logout();
    navigate("/login", { replace: true });
  };

  if (isAdministrator) return <AdminHomePage />;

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
        {(isAdministrator || isCoordinator) ? (
          <div className="admin-action-card">
            <div><h3>Student Directory</h3><p>Search students, review their scheduling workflow, and manage advisor membership.</p></div>
            <Link to={isAdministrator ? "/admin/students" : "/coordinator/students"} className="admin-nav-button">View Students <span>→</span></Link>
          </div>
        ) : null}
        {isCoordinator ? (
          <div className="admin-action-card">
            <div><h3>Schedule history</h3><p>See every advising schedule that was processed or reopened, by whom, when and why.</p></div>
            <Link to="/schedule-history" className="admin-nav-button">View History <span>→</span></Link>
          </div>
        ) : null}
        {isCoordinator ? (
          <div className="admin-action-card">
            <div><h3>Pending work</h3><p>See every student's workflow status, blocking step and requests awaiting action, grouped by student type, request type and Advisor.</p></div>
            <Link to="/coordinator/pending-work" className="admin-nav-button">View Dashboard <span>→</span></Link>
          </div>
        ) : null}
        {isCoordinator ? (
          <div className="admin-action-card">
            <div><h3>Graduation Plans</h3><p>Search and review submitted plans, then accept them or return them to the Advisor with a response note.</p></div>
            <Link to="/coordinator/graduation-plans" className="admin-nav-button">View Plans <span>→</span></Link>
          </div>
        ) : null}
        {isCoordinator ? (
          <div className="admin-action-card">
            <div><h3>Extra-hours requests</h3><p>Review requests and filter them by requesting Advisor, decision, settlement option, and settlement status.</p></div>
            <Link to="/coordinator/extra-hours-requests" className="admin-nav-button">View Requests <span>→</span></Link>
          </div>
        ) : null}
        {isCoordinator ? (
          <div className="admin-action-card">
            <div><h3>Mandatory-course removals</h3><p>Review removal requests and search or filter them by student, course, Advisor, status, and submission date.</p></div>
            <Link to="/coordinator/mandatory-course-removal-requests" className="admin-nav-button">View Requests <span>→</span></Link>
          </div>
        ) : null}
        {(isAdministrator || isCoordinator) ? (
          <div className="admin-action-card">
            <div><h3>Standard Schedule Templates</h3><p>Configure standard weekly schedule templates, course offerings, and assign normal students.</p></div>
            <Link to="/coordinator/standard-schedules" className="admin-nav-button">Manage Templates <span>→</span></Link>
          </div>
        ) : null}
        {(isAdministrator || isCoordinator) ? (
          <div className="admin-action-card">
            <div><h3>Schedule Activity History</h3><p>View, filter, search, and export the audit history of schedule processing and reopening actions.</p></div>
            <Link to={isAdministrator ? "/admin/schedule-history" : "/coordinator/schedule-history"} className="admin-nav-button">View History <span>→</span></Link>
          </div>
        ) : null}
        <div className="identity-card"><div className="avatar">{user.fullName.charAt(0)}</div><div><p className="identity-name">{user.fullName}</p><p className="identity-email">{user.email}</p></div></div>
        {isCoordinator && <div className="admin-action-card"><div><h3>Extra-hours Financial Records</h3><p>Search payments and deferred charges, filter financial records, and open their details.</p></div><Link to="/financial-records" className="admin-nav-button">View Financial Records <span>→</span></Link></div>}
        <div className="admin-action-card"><div><h3>My Profile</h3><p>View your account information and role-specific details.</p></div><Link to="/my/profile" className="admin-nav-button">View Profile <span>→</span></Link></div>
        <div className="admin-action-card"><div><h3>My Notifications</h3><p>View your in-app notifications and mark them as read.</p></div><Link to="/notifications" className="admin-nav-button">View Notifications <span>→</span></Link></div>
        {isAdministrator && <div className="admin-action-card"><div><h3>Academic Terms & Deadlines</h3><p>Create new terms, adjust teaching dates, and configure advising/schedule-swap deadlines.</p></div><Link to="/admin/terms" className="admin-nav-button">Manage Terms <span>→</span></Link></div>}
        {isAdvisingStaff && <div className="admin-action-card"><div><h3>Advising Students</h3><p>See every advising student with their assigned advisor, workflow status and what is blocking their schedule.</p></div><Link to="/advising/students" className="admin-nav-button">View Students <span>→</span></Link></div>}
        {isAdvisor && <div className="admin-action-card"><div><h3>Graduation Plans</h3><p>Manage your private drafts and track every plan you have submitted for review.</p></div><Link to="/advising/graduation-plans" className="admin-nav-button">View Plans <span>→</span></Link></div>}
        {isAdvisingStaff && <div className="admin-action-card"><div><h3>Slot-Change Requests</h3><p>Search and review advising-student slot-change requests by student ID, full name, or course code.</p></div><Link to="/advising/slot-change-requests" className="admin-nav-button">View Requests <span>→</span></Link></div>}
        {isStudent && <div className="admin-action-card"><div><h3>My Academic History</h3><p>Review your completed courses and grades, current courses and remaining courses, and download your transcript as a PDF.</p></div><Link to="/my/academic-history" className="admin-nav-button">View History <span>→</span></Link></div>}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>My Wallet</h3><p>View your wallet balance, refund credits, payment debits, and transaction history.</p></div><Link to="/my/wallet" className="admin-nav-button">View Wallet <span>→</span></Link></div>}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>Payments & Deferred Charges</h3><p>Review extra-hours payments and deferred charges, including settlement options and statuses.</p></div><Link to="/my/payment-history" className="admin-nav-button">View History <span>→</span></Link></div>}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>Extra-hours requests</h3><p>Review approved extra-hours requests and choose your intended settlement path.</p></div><Link to="/my/extra-hours-requests" className="admin-nav-button">Review Requests <span>→</span></Link></div>}
        {/* Requirement 114: only advising students discover their accepted plans here. */}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>Graduation plan</h3><p>View your accepted graduation plans and the courses planned for each academic term.</p></div><Link to="/my/graduation-plans" className="admin-nav-button">View Plan <span>→</span></Link></div>}
        {/* Requirement 115: own exit-exam status and Coordinator responses. */}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>Exit-exam requests</h3><p>View the status and Coordinator response for exit-exam requests submitted for you.</p></div><Link to="/my/exit-exam-requests" className="admin-nav-button">View Requests <span>→</span></Link></div>}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>Scheduling Preferences</h3><p>Submit your scheduling preferences including preferred days, times, and groups for your advisor to consider.</p></div><Link to="/my/scheduling-preferences" className="admin-nav-button">Set Preferences <span>→</span></Link></div>}
        {isStudent && <div className="admin-action-card"><div><h3>My Schedule</h3><p>View your current weekly schedule including course times, locations, and days off.</p></div><Link to="/my/schedule" className="admin-nav-button">View Schedule <span>→</span></Link></div>}
        {isAdministrator && <div className="admin-action-card"><div><h3>Course Catalogue</h3><p>Browse, search, and manage the university's complete catalogue of core, elective, and humanities courses.</p></div><Link to="/courses" className="admin-nav-button">View Catalogue <span>→</span></Link></div>}
        {isStudent && effectiveStudentType === "ADVISING" && <div className="admin-action-card"><div><h3>My slot-change requests</h3><p>Review your submitted slot-change requests, current status, advisor response, and any approved replacement slot.</p></div><Link to="/my/slot-change-requests" className="admin-nav-button">View Requests <span>→</span></Link></div>}
      </section>
    </main>
  );
}
