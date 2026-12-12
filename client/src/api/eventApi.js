import api from "./axios";

export const getMyEvents = (params = {}) => api.get("/api/events", { params });
export const createMyEvent = (payload) => api.post("/api/events", payload);
export const updateMyEvent = (eventId, payload) =>
  api.patch(`/api/events/${encodeURIComponent(eventId)}`, payload);
export const deleteMyEvent = (eventId) =>
  api.delete(`/api/events/${encodeURIComponent(eventId)}`);
export const syncMyEvent = (eventId) =>
  api.post(`/api/events/${encodeURIComponent(eventId)}/sync`, {});
