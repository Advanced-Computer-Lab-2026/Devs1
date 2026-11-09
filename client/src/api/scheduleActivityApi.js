import api from "./axios";

export const listScheduleActivities = (params) =>
  api.get("/api/schedule-activities", { params });

export const exportScheduleActivitiesCsv = (params) =>
  api.get("/api/schedule-activities/export", {
    params,
    responseType: "blob",
  });

export const getScheduleActivityErrorMessage = (error, fallback) => {
  return (
    error.response?.data?.message ||
    (error.response
      ? fallback
      : "Unable to connect to the server. Please try again.")
  );
};

