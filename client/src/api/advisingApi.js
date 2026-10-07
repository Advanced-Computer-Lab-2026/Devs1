import api from "./axios";

// Requirement 50.
export const listAdvisingStudents = () => api.get("/api/advising-students");

// Requirement 54. Without a student ID the signed-in advising student's own
// history is returned; the server rejects any other combination.
const historyPath = (studentId) =>
  studentId
    ? `/api/advising-students/${encodeURIComponent(studentId)}/academic-history`
    : "/api/advising-students/me/academic-history";

export const getAcademicHistory = (studentId) => api.get(historyPath(studentId));

// Requirement 56. Requested as a blob because the download needs the auth
// header, which a plain link cannot send.
export const downloadTranscriptPdf = (studentId) =>
  api.get(`${historyPath(studentId)}/pdf`, { responseType: "blob" });

// Error bodies of blob requests arrive as a Blob too, so the JSON message has to
// be read out before it can be shown.
export const readBlobErrorMessage = async (error, fallback) => {
  const data = error.response?.data;
  if (!error.response) return "Unable to connect to the server. Please try again.";
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text()).message || fallback;
    } catch {
      return fallback;
    }
  }
  return data?.message || fallback;
};


// Requirement 89.
export const getMyWallet = () => api.get("/api/advising-students/me/wallet");

// Requirement 57. Without a student ID the signed-in advising student's own
// preferences are returned; the server rejects any other combination.
const preferencesPath = (studentId) =>
  studentId
    ? `/api/advising-students/${encodeURIComponent(studentId)}/scheduling-preferences`
    : "/api/advising-students/me/scheduling-preferences";

export const getSchedulingPreferences = (studentId) =>
  api.get(preferencesPath(studentId));

export const submitSchedulingPreferences = (preferences, note, studentId) =>
  api.post(preferencesPath(studentId), { preferences, note });

export const updateSchedulingPreferences = (preferences, note, studentId) =>
  api.put(preferencesPath(studentId), { preferences, note });
