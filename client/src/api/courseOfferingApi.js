import api from "./axios";

export const COURSE_OFFERING_REQUEST_TIMEOUT_MS = 30000;

const offeringRequestConfig = { timeout: COURSE_OFFERING_REQUEST_TIMEOUT_MS };

export const getCourseOfferingErrorMessage = (error, fallback) => {
  const responseData = error.response?.data;
  const validationErrors = Array.isArray(responseData?.errors)
    ? responseData.errors
        .map(({ field, message }) =>
          [field, message].filter(Boolean).join(": ")
        )
        .filter(Boolean)
    : [];

  if (validationErrors.length > 0) {
    const heading = responseData.message && responseData.message !== "Invalid request."
      ? `${responseData.message} `
      : "Validation failed: ";
    return `${heading}${validationErrors.join("; ")}`;
  }

  if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
    return "The course offering request timed out after 30 seconds. The server did not confirm whether it was saved. Check the course offerings list before trying again.";
  }

  return (
    responseData?.message ||
    (error.response
      ? fallback
      : "Unable to connect to the server. Please try again.")
  );
};

export const listCourseOfferings = (params, { signal } = {}) =>
  api.get("/api/course-offerings", { ...offeringRequestConfig, params, signal });

export const getCourseOffering = (offeringId) =>
  api.get(`/api/course-offerings/${offeringId}`, offeringRequestConfig);

export const createCourseOffering = (payload) =>
  api.post("/api/course-offerings", payload, offeringRequestConfig);

export const updateCourseOffering = (offeringId, payload) =>
  api.put(`/api/course-offerings/${offeringId}`, payload, offeringRequestConfig);

export const saveCourseOfferingGroup = (offeringId, group) =>
  api.patch(`/api/course-offerings/${offeringId}/groups`, group, offeringRequestConfig);

export const deleteCourseOffering = (offeringId) =>
  api.delete(`/api/course-offerings/${offeringId}`, offeringRequestConfig);

export const deleteCourseOfferingGroup = (offeringId, groupId) =>
  api.delete(`/api/course-offerings/${offeringId}/groups/${groupId}`, offeringRequestConfig);

export const duplicateCourseOfferings = (payload) =>
  api.post("/api/course-offerings/duplicate", payload, offeringRequestConfig);
