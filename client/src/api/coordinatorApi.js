import api from "./axios";

export const listCoordinatorStudents = (filters) => api.get("/api/coordinator/students", { params: filters });
export const getCoordinatorStudent = (studentId) => api.get(`/api/coordinator/students/${encodeURIComponent(studentId)}`);
export const updateAccountStatus = (userId, accountStatus) => api.patch(`/api/coordinator/users/${userId}/account-status`, { accountStatus });
export const lookupAdvisor = (email) => api.get("/api/coordinator/advisors/lookup", { params: { email } });
export const addAdvisor = (email) => api.post("/api/coordinator/advisors", { email });
export const removeAdvisor = (email) => api.delete("/api/coordinator/advisors", { data: { email } });
