import api from "./axios";

export const listCourseOfferings = (params) =>
  api.get("/api/course-offerings", { params });

export const getCourseOffering = (offeringId) =>
  api.get(`/api/course-offerings/${offeringId}`);

export const createCourseOffering = (payload) =>
  api.post("/api/course-offerings", payload);

export const updateCourseOffering = (offeringId, payload) =>
  api.put(`/api/course-offerings/${offeringId}`, payload);

export const saveCourseOfferingGroup = (offeringId, group) =>
  api.patch(`/api/course-offerings/${offeringId}/groups`, group);

export const deleteCourseOffering = (offeringId) =>
  api.delete(`/api/course-offerings/${offeringId}`);

export const deleteCourseOfferingGroup = (offeringId, groupId) =>
  api.delete(`/api/course-offerings/${offeringId}/groups/${groupId}`);
