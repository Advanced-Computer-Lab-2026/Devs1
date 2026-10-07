import api from "./axios";

export const listStandardScheduleTemplates = (filters) =>
  api.get("/api/standard-schedules", { params: filters });

export const getStandardScheduleTemplate = (templateId) =>
  api.get(`/api/standard-schedules/${encodeURIComponent(templateId)}`);

export const createStandardScheduleTemplate = (data) =>
  api.post("/api/standard-schedules", data);

export const updateStandardScheduleTemplate = (templateId, data) =>
  api.put(`/api/standard-schedules/${encodeURIComponent(templateId)}`, data);

export const deleteStandardScheduleTemplate = (templateId) =>
  api.delete(`/api/standard-schedules/${encodeURIComponent(templateId)}`);

