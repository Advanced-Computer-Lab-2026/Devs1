import api from "./axios";

export const listCatalogueCourses = (params) =>
  api.get("/api/catalogue/courses", { params });

export const listAcademicTerms = (params) =>
  api.get("/api/catalogue/terms", { params });
