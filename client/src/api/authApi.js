import api from "./axios";

export const login = (email, password) =>
  api.post("/api/auth/login", { email, password });

export const requestPasswordReset = (email) =>
  api.post("/api/auth/forgot-password", { email });

export const resetPassword = (email, otp, newPassword) =>
  api.post("/api/auth/reset-password", { email, otp, newPassword });

export const logout = () => api.post("/api/auth/logout");

export const getApiErrorMessage = (error, fallback) =>
  error.response?.data?.message ||
  (error.response ? fallback : "Unable to connect to the server. Please try again.");
