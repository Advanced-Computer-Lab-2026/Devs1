import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getMyProfile } from "../api/profileApi";
import { useAuth } from "../context/useAuth";
import AdminHomePage from "./AdminHomePage";
import AdvisingStudentHomePage from "./AdvisingStudentHomePage";
import AdvisorHomePage from "./AdvisorHomePage";
import CoordinatorHomePage from "./CoordinatorHomePage";
import StandardStudentHomePage from "./StandardStudentHomePage";
import api from "../api/axios";

export default function HomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [studentType, setStudentType] = useState(user?.studentType || null);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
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
    if (user.role !== "ADVISOR" && user.role !== "COORDINATOR") return;
    let cancelled = false;
    api.get("/api/notifications").then(({ data }) => {
      if (!cancelled) {
        setUnreadNotificationCount((data.notifications || []).filter((notification) => !notification.isRead).length);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [user]);

  const isAdministrator = user.role === "ADMINISTRATOR";
  const isAdvisor = user.role === "ADVISOR";
  const isCoordinator = user.role === "COORDINATOR";

  const handleLogout = async () => {
    setLoading(true);
    await logout();
    navigate("/login", { replace: true });
  };

  if (isAdvisingStudent) return <AdvisingStudentHomePage user={user} onLogout={handleLogout} loggingOut={loading} />;
  if (isAdministrator) return <AdminHomePage user={user} onLogout={handleLogout} loggingOut={loading} />;
  if (isAdvisor) return <AdvisorHomePage unreadNotificationCount={unreadNotificationCount} />;
  if (isCoordinator) return <CoordinatorHomePage unreadNotificationCount={unreadNotificationCount} />;

  return <StandardStudentHomePage user={user} onLogout={handleLogout} loggingOut={loading} />;
}
