import api from "./axios";

export const listSlotChangeRequests = (params) =>
  api.get("/api/slot-change-requests", { params });

export const getMySlotChangeRequests = () =>
  api.get("/api/slot-change-requests/me");

export const createSlotChangeRequest = (data) =>
  api.post("/api/slot-change-requests", data);

export const getSlotChangeComparison = (requestId) =>
  api.get(`/api/slot-change-requests/${requestId}/comparison`);

export const withdrawSlotChangeRequest = (requestId) =>
  api.post(`/api/slot-change-requests/${requestId}/withdraw`);

export const decideSlotChangeRequest = (requestId, data) =>
  api.patch(`/api/slot-change-requests/${requestId}/decision`, data);

export const getSlotChangeErrorMessage = (error, fallback) => {
  return (
    error.response?.data?.message ||
    (error.response
      ? fallback
      : "Unable to connect to the server. Please try again.")
  );
};
