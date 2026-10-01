import api from "./axios";

// Requirement 6 returns workflow summaries; requirements 7-8 pass search and
// directory filter values through to the coordinator student index.
export const listCoordinatorStudents = (filters) => api.get("/api/coordinator/students", { params: filters });
