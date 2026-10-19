import api from "./axios";

export const listSlotChangeRequests = (params) =>
  api.get("/api/slot-change-requests", { params });

export const getSlotChangeErrorMessage = (error, fallback) => {
  return (
    error.response?.data?.message ||
    (error.response
      ? fallback
      : "Unable to connect to the server. Please try again.")
  );
};

