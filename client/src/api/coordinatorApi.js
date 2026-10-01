import api from "./axios";

// Requirement 6 returns workflow summaries; requirements 7-8 pass search and
// directory filter values through to the coordinator student index.
export const listCoordinatorStudents = (filters) => api.get("/api/coordinator/students", { params: filters });
// Requirement 9: load the selected student's summary.
export const getCoordinatorStudent = (studentId) => api.get(`/api/coordinator/students/${encodeURIComponent(studentId)}`);
// Requirement 10: administrators update only the user's account status.
export const updateAccountStatus = (userId, accountStatus) => api.patch(`/api/coordinator/users/${userId}/account-status`, { accountStatus });
