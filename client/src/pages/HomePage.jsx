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
    if (user.role !== "ADVISOR" && user.role !== "COORDINATOR") return;
    const key = `notifications:last-opened:${user?.id || user?._id || user?.email}`;
    const lastOpened = Number(localStorage.getItem(key) || 0);
    api.get("/api/notifications").then(({ data }) => {
      setNewNotificationCount((data.notifications || []).filter((notification) =>
        new Date(notification.createdAt).getTime() > lastOpened
      ).length);
    }).catch(() => {});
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
  if (isAdvisor) return <AdvisorHomePage newNotificationCount={newNotificationCount} />;
  if (isCoordinator) return <CoordinatorHomePage newNotificationCount={newNotificationCount} />;

  return <StandardStudentHomePage user={user} onLogout={handleLogout} loggingOut={loading} />;
}
