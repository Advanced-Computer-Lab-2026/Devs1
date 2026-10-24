import { useCallback, useEffect, useState } from "react";
import { login as loginRequest, logout as logoutRequest } from "../api/authApi";
import { getApiErrorMessage } from "../api/authApi";
import { getMyProfile } from "../api/profileApi";
import { AuthContext } from "./authContext";

const readStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem("gucUser")) || null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readStoredUser);
  const [token, setToken] = useState(() => localStorage.getItem("gucToken"));
  const [studentProfile, setStudentProfile] = useState(null);
  const [studentProfileLoading, setStudentProfileLoading] = useState(user?.role === "STUDENT");
  const [studentProfileError, setStudentProfileError] = useState("");
  const [profileAttempt, setProfileAttempt] = useState(0);

  // Navigation and the student start page share the same profile read. This
  // avoids different student-type menus when older stored sessions lack it.
  useEffect(() => {
    if (user?.role !== "STUDENT" || !token) return undefined;
    let cancelled = false;
    getMyProfile().then(({ data }) => {
      if (!cancelled) { setStudentProfile(data); setStudentProfileError(""); }
    }).catch((error) => {
      if (!cancelled) setStudentProfileError(getApiErrorMessage(error, "Unable to load your semester information."));
    }).finally(() => { if (!cancelled) setStudentProfileLoading(false); });
    return () => { cancelled = true; };
  }, [user?.role, token, profileAttempt]);

  const refreshStudentProfile = useCallback(() => {
    setStudentProfileLoading(true);
    setStudentProfileError("");
    setProfileAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (user?.role !== "STUDENT" || !token) return undefined;
    window.addEventListener("focus", refreshStudentProfile);
    return () => window.removeEventListener("focus", refreshStudentProfile);
  }, [user?.role, token, refreshStudentProfile]);

  const login = async (email, password) => {
    const response = await loginRequest(email, password);
    localStorage.setItem("gucToken", response.data.token);
    localStorage.setItem("gucUser", JSON.stringify(response.data.user));
    setToken(response.data.token);
    setUser(response.data.user);
    setStudentProfile(null);
    setStudentProfileError("");
    setStudentProfileLoading(response.data.user.role === "STUDENT");
    return response.data;
  };

  const clearSession = () => {
    localStorage.removeItem("gucToken");
    localStorage.removeItem("gucUser");
    setToken(null);
    setUser(null);
    setStudentProfile(null);
    setStudentProfileError("");
    setStudentProfileLoading(false);
  };

  const logout = async () => {
    try {
      if (token) await logoutRequest();
    } finally {
      clearSession();
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isAuthenticated: Boolean(token && user), login, logout, studentProfile, studentProfileLoading, studentProfileError, refreshStudentProfile }}>
      {children}
    </AuthContext.Provider>
  );
}
