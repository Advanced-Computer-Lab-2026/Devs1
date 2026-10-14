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

// Requirement 33: Get lecture, tutorial, and lab details for a registered course
const courseDetailsPath = (courseId, studentId) =>
  studentId
    ? `/api/schedules/${encodeURIComponent(studentId)}/courses/${encodeURIComponent(courseId)}`
    : `/api/schedules/me/courses/${encodeURIComponent(courseId)}`;

export const getStudentCourseDetails = (courseId, studentId) =>
  api.get(courseDetailsPath(courseId, studentId));

// Requirement 34: Get eligible destination groups for whole-schedule swap
export const getEligibleSwapGroups = () => api.get("/api/schedules/me/swap-groups");

// Requirement 37: open requests that the current normal student can complete.
export const getEligibleSwapRequests = () => api.get("/api/schedules/me/swap-requests/open");

// Requirement 39: requests submitted by the current normal student.
export const getMySwapRequests = () => api.get("/api/schedules/me/swap-requests");

export const createSwapRequest = (desiredGroupNumbers) =>
  api.post("/api/schedules/me/swap-requests", { desiredGroupNumbers });

export const completeSwapRequest = (requestId) =>
  api.post(`/api/schedules/me/swap-requests/${encodeURIComponent(requestId)}/complete`);

export const withdrawSwapRequest = (requestId) =>
  api.delete(`/api/schedules/me/swap-requests/${encodeURIComponent(requestId)}`);
