import api from "./axios";

export const getCourses = (params = {}) => api.get("/api/courses", { params });

export const getCourseById = (id) => api.get(`/api/courses/${id}`);

export const createCourse = (data) => api.post("/api/courses", data);

export const updateCourse = (id, data) => api.put(`/api/courses/${id}`, data);

export const deleteCourse = (id) => api.delete(`/api/courses/${id}`);

// Bulk import from a CSV file (requirement 128). Pass dryRun = true to validate
// the file and preview what would change without writing anything. The file is
// read with FileReader in the browser and sent as a plain string, which avoids
// needing a multipart upload dependency.
export const importCourses = (csv, { dryRun = false } = {}) =>
  api.post("/api/courses/import", { csv }, { params: dryRun ? { dryRun: "true" } : {} });
