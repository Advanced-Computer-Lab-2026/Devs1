import api from "./axios";

export const listSlotChangeRequests = (params) =>
  api.get("/api/slot-change-requests", { params });

export const getMySlotChangeRequests = () =>
  api.get("/api/slot-change-requests/me");

export const getSlotChangeComparison = (requestId) =>
  api.get(`/api/slot-change-requests/${requestId}/comparison`);

export const withdrawSlotChangeRequest = (requestId) =>
  api.post(`/api/slot-change-requests/${requestId}/withdraw`);

// Requirement 40: { course, componentType, currentSlot, preferenceNote? }
export const createSlotChangeRequest = (body) =>
  api.post("/api/slot-change-requests", body);

// Requirement 46: one request's full details (Advisor/Coordinator).
export const getSlotChangeRequestDetails = (requestId) =>
  api.get(`/api/slot-change-requests/${encodeURIComponent(requestId)}`);

// Requirement 48: { decision: "APPROVED", replacementSlot: { courseOffering, groupNumber }, responseNote? }
// or { decision: "REJECTED", responseNote? }.
export const decideSlotChangeRequest = (requestId, body) =>
  api.patch(`/api/slot-change-requests/${encodeURIComponent(requestId)}/decide`, body);

export const getSlotChangeErrorMessage = (error, fallback) => {
  const data = error.response?.data;
  // Joi failures carry field-level details; show them instead of the generic message.
  if (Array.isArray(data?.errors) && data.errors.length) {
    return data.errors.map((item) => item.message).join(" ");
  }
  return (
    data?.message ||
    (error.response
      ? fallback
      : "Unable to connect to the server. Please try again.")
  );
};
