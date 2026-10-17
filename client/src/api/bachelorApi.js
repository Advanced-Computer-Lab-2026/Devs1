import api from "./axios";

// Requirement 60: bachelor catalogue (projects) and per-term bachelor offerings.
export const listBachelorProjects = (params = {}) => api.get("/api/bachelor-projects", { params });
export const createBachelorProject = (data) => api.post("/api/bachelor-projects", data);
export const updateBachelorProject = (id, data) => api.put(`/api/bachelor-projects/${encodeURIComponent(id)}`, data);
export const deleteBachelorProject = (id) => api.delete(`/api/bachelor-projects/${encodeURIComponent(id)}`);

export const listBachelorOfferings = (academicTerm) =>
  api.get("/api/bachelor-offerings", { params: academicTerm ? { academicTerm } : {} });
export const createBachelorOffering = (data) => api.post("/api/bachelor-offerings", data);
export const updateBachelorOffering = (id, meetings) =>
  api.put(`/api/bachelor-offerings/${encodeURIComponent(id)}`, { meetings });
export const setBachelorOfferingPublication = (id, publicationStatus) =>
  api.patch(`/api/bachelor-offerings/${encodeURIComponent(id)}/publication`, { publicationStatus });
export const deleteBachelorOffering = (id) => api.delete(`/api/bachelor-offerings/${encodeURIComponent(id)}`);
