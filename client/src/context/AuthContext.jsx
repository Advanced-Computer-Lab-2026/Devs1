import { useCallback, useState } from "react";
import { login as loginRequest, logout as logoutRequest } from "../api/authApi";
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
  const [loginWarning, setLoginWarning] = useState(null);
  const clearLoginWarning = useCallback(() => setLoginWarning(null), []);
  const [token, setToken] = useState(() => localStorage.getItem("gucToken"));

  const login = async (email, password) => {
    const response = await loginRequest(email, password);
    localStorage.setItem("gucToken", response.data.token);
    localStorage.setItem("gucUser", JSON.stringify(response.data.user));
    setLoginWarning(response.data.probationWarning || null);
    setToken(response.data.token);
    setUser(response.data.user);
    return response.data;
  };

  const clearSession = () => {
    localStorage.removeItem("gucToken");
    localStorage.removeItem("gucUser");
    setToken(null);
    setUser(null);
    setLoginWarning(null);
  };

  const logout = async () => {
    try {
      if (token) await logoutRequest();
    } finally {
      clearSession();
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, loginWarning, clearLoginWarning, isAuthenticated: Boolean(token && user), login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
