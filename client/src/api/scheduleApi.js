import api from "./axios";

// Requirement 31: Get the current schedule for a student
// Without a student ID, the signed-in student's own schedule is returned.
// With a student ID, advisors/coordinators can view an advising student's schedule.
const schedulePath = (studentId) =>
  studentId
    ? `/api/schedules/${encodeURIComponent(studentId)}/current`
    : "/api/schedules/me/current";

export const getStudentSchedule = (studentId) => api.get(schedulePath(studentId));
