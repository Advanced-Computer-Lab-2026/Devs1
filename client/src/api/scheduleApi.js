import api from "./axios";

// Requirement 31: Get the current schedule for a student
// Without a student ID, the signed-in student's own schedule is returned.
// With a student ID, advisors/coordinators can view an advising student's schedule.
const schedulePath = (studentId) =>
  studentId
    ? `/api/schedules/${encodeURIComponent(studentId)}/current`
    : "/api/schedules/me/current";

export const getStudentSchedule = (studentId) => api.get(schedulePath(studentId));

// Requirement 49: the signed-in student's processed schedule as a PDF. Requested
// as a blob because the download needs the auth header.
export const downloadSchedulePdf = () =>
  api.get("/api/schedules/me/current/pdf", { responseType: "blob" });

// Requirement 32: Get registered courses and total credit hours for a student
const registeredCoursesPath = (studentId) =>
  studentId
    ? `/api/schedules/${encodeURIComponent(studentId)}/registered-courses`
    : "/api/schedules/me/registered-courses";

export const getStudentRegisteredCourses = (studentId) => api.get(registeredCoursesPath(studentId));
