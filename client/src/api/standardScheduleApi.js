import api from "./axios";

export const listStandardScheduleTemplates = (filters) =>
  api.get("/api/standard-schedules", { params: filters });
export const listStandardSchedules = listStandardScheduleTemplates;

export const getStandardScheduleTemplate = (templateId) =>
  api.get(`/api/standard-schedules/${encodeURIComponent(templateId)}`);
export const getStandardSchedule = getStandardScheduleTemplate;

export const createStandardScheduleTemplate = (data) =>
  api.post("/api/standard-schedules", data);
export const createStandardSchedule = createStandardScheduleTemplate;

export const updateStandardScheduleTemplate = (templateId, data) =>
  api.put(`/api/standard-schedules/${encodeURIComponent(templateId)}`, data);
export const updateStandardSchedule = updateStandardScheduleTemplate;

export const deleteStandardScheduleTemplate = (templateId) =>
  api.delete(`/api/standard-schedules/${encodeURIComponent(templateId)}`);
export const deleteStandardSchedule = deleteStandardScheduleTemplate;
