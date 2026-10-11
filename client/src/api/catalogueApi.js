import api from "./axios";

export const listCatalogueCourses = (params, config = {}) =>
  api.get("/api/catalogue/courses", { ...config, params });

export const listAcademicTerms = (params, config = {}) =>
  api.get("/api/catalogue/terms", { ...config, params });
