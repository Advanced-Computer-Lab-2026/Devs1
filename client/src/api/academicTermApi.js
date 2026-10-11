import api from "./axios";

export const getAcademicTerms = (config = {}) =>
  api.get("/api/academic-terms", config);

export const getActiveAcademicTerm = () => api.get("/api/academic-terms/active");

export const getAcademicTermById = (id) => api.get(`/api/academic-terms/${id}`);

export const createAcademicTerm = (data) => api.post("/api/academic-terms", data);

export const updateAcademicTerm = (id, data) => api.put(`/api/academic-terms/${id}`, data);

export const deleteAcademicTerm = (id) => api.delete(`/api/academic-terms/${id}`);
