import api from "./axios";

// Requirement 115: the authenticated account determines request ownership.
export const getMyExitExamRequests = (page, limit) =>
  api.get("/api/advising-students/me/exit-exam-requests", { params: { page, limit } });
