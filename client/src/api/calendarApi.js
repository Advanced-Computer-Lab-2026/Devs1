import api from "./axios";

export const getCalendarStatus = () => api.get("/api/calendar");
export const authorizeGoogleCalendar = () => api.post("/api/calendar/google/authorize", {}, { withCredentials: true });
export const synchronizeCalendar = () => api.post("/api/calendar/synchronize", {});
export const disconnectCalendar = () => api.delete("/api/calendar", { data: {} });
