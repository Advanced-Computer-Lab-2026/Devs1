import api from "./axios";

// Requirement 114: the server resolves the signed-in student's accepted plans.
export const getMyGraduationPlans = (page, limit) =>
  api.get("/api/advising-students/me/graduation-plans", { params: { page, limit } });
