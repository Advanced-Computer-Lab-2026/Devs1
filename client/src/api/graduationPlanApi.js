import api from "./axios";

// Requirement 114: the server resolves the signed-in student's accepted plans.
export const getMyGraduationPlans = (page, limit) =>
  api.get("/api/advising-students/me/graduation-plans", { params: { page, limit } });

export const getGraduationPlanBuilder = (studentId) =>
  api.get(`/api/advising-students/${encodeURIComponent(studentId)}/graduation-plan`);

export const saveGraduationPlan = (studentId, action, terms) =>
  api.put(`/api/advising-students/${encodeURIComponent(studentId)}/graduation-plan`, { action, terms });

export const requestGraduationExitExam = (studentId, courseId, reason, terms) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/graduation-plan/exit-exam-requests`, { courseId, reason, terms });

export const getMyAdvisorGraduationPlans = () => api.get("/api/advising-students/graduation-plans");

export const getMyAdvisorSubmittedPlan = (planId) =>
  api.get(`/api/advising-students/graduation-plans/${encodeURIComponent(planId)}`);

export const deleteMyDraftGraduationPlan = (planId) =>
  api.delete(`/api/advising-students/graduation-plans/${encodeURIComponent(planId)}`);
