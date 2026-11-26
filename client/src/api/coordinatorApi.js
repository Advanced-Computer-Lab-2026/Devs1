import api from "./axios";

// Requirement 69: decide the selected request; ownership and audit fields stay server-controlled.
export const decideMandatoryCourseRemoval = (requestId, status, responseNote) =>
  api.patch(`/api/coordinator/mandatory-course-removal-requests/${encodeURIComponent(requestId)}/decision`, {
    status,
    responseNote,
  });

// Requirements 65-67: list removal requests by search text, Advisor, status and submission dates.
export const listMandatoryCourseRemovalRequests = (filters) =>
  api.get("/api/coordinator/mandatory-course-removal-requests", { params: filters });
// Requirement 68: open the details of one request selected from the list.
export const getMandatoryCourseRemovalRequest = (requestId) =>
  api.get(`/api/coordinator/mandatory-course-removal-requests/${encodeURIComponent(requestId)}`);

// Requirement 6 returns workflow summaries; requirements 7-8 pass search and
// directory filter values through to the coordinator student index.
export const listCoordinatorStudents = (filters) => api.get("/api/coordinator/students", { params: filters });
// Requirement 86: Coordinators list extra-hours requests using their selected filters.
export const listCoordinatorExtraHoursRequests = (filters) =>
  api.get("/api/coordinator/extra-hours-requests", { params: filters });
// Requirement 87: Coordinators make a final extra-hours decision with a note.
export const decideCoordinatorExtraHoursRequest = (requestId, status, responseNote) =>
  api.patch(`/api/coordinator/extra-hours-requests/${encodeURIComponent(requestId)}/decision`, {
    status,
    responseNote,
  });
// Requirement 9: load the selected student's summary.
export const getCoordinatorStudent = (studentId) => api.get(`/api/coordinator/students/${encodeURIComponent(studentId)}`);
export const assignNormalBachelorProject = (studentId, data) =>
  api.post(`/api/coordinator/students/${encodeURIComponent(studentId)}/bachelor-project`, data);
export const removeNormalBachelorProject = (studentId, data) =>
  api.delete(`/api/coordinator/students/${encodeURIComponent(studentId)}/bachelor-project`, { data });
// Requirement 10: administrators update only the user's account status.
export const updateAccountStatus = (userId, accountStatus) => api.patch(`/api/coordinator/users/${userId}/account-status`, { accountStatus });
// Requirement 11: validate an advisor's email and retrieve the display name.
export const lookupAdvisor = (email) => api.get("/api/coordinator/advisors/lookup", { params: { email } });
export const addAdvisor = (email) => api.post("/api/coordinator/advisors", { email });
// Requirement 12: remove advisor membership while retaining prior history.
export const removeAdvisor = (email) => api.delete("/api/coordinator/advisors", { data: { email } });
// Requirement 14: assign or reassign an active advisor to an advising student.
export const assignAdvisorToStudent = (studentId, email) =>
  api.put(`/api/coordinator/students/${encodeURIComponent(studentId)}/advisor-assignment`, { email });
// Requirement 30: coordinators assign or reassign a standard schedule template to a normal student.
export const assignStandardScheduleToStudent = (studentId, templateId) =>
  api.put(`/api/coordinator/students/${encodeURIComponent(studentId)}/standard-schedule`, { templateId });

// Requirement 122: read-only pending-work dashboard for the Coordinator.
export const getPendingWorkDashboard = () => api.get("/api/coordinator/pending-work");

// Requirement 123: automatically recorded schedule processing and reopening history.
export const getScheduleHistory = (filters = {}) => api.get("/api/coordinator/schedule-history", { params: filters });

// Requirements 110-113: list, view and decide submitted graduation plans.
export const listCoordinatorGraduationPlans = (filters = {}) =>
  api.get("/api/coordinator/graduation-plans", { params: filters });
export const getCoordinatorGraduationPlan = (planId) =>
  api.get(`/api/coordinator/graduation-plans/${encodeURIComponent(planId)}`);
export const decideCoordinatorGraduationPlan = (planId, status, responseNote) =>
  api.patch(`/api/coordinator/graduation-plans/${encodeURIComponent(planId)}/decision`, { status, responseNote });

// Coordinators decide an exit-exam request embedded in a submitted plan.
export const decideCoordinatorExitExamRequest = (requestId, status, responseNote) =>
  api.patch(`/api/coordinator/exit-exam-requests/${encodeURIComponent(requestId)}/decision`, { status, responseNote });

export const getStudentScheduleHistory = (studentId, filters = {}) =>
  api.get(`/api/coordinator/students/${encodeURIComponent(studentId)}/schedule-history`, { params: filters });

export const lookupUserByUsername = (username) =>
  api.get("/api/coordinator/users/lookup", { params: { username } });
