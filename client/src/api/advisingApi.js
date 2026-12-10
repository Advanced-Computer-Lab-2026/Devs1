import api from "./axios";

// Requirements 50-52. `params` carries the optional search and filters.
export const listAdvisingStudents = (params = {}) => api.get("/api/advising-students", { params });

// Requirement 53.
export const getAdvisingStudent = (studentId) =>
  api.get(`/api/advising-students/${encodeURIComponent(studentId)}`);

// Requirement 62: create a draft for the term displayed in the student's details.
export const createAdvisingDraft = (studentId, academicTerm) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule`, { academicTerm });

// Requirement 70: view non-mandatory course eligibility for the selected term.
export const getEligibleAdvisingCourses = (studentId, academicTerm) =>
  api.get(`/api/advising-students/${encodeURIComponent(studentId)}/eligible-courses`, { params: { academicTerm } });

// Requirement 75: view available slots and remaining capacities for one eligible offering.
export const getAdvisingCourseSlots = (studentId, academicTerm, courseOfferingId) =>
  api.get(
    `/api/advising-students/${encodeURIComponent(studentId)}/eligible-courses/${encodeURIComponent(courseOfferingId)}/slots`,
    { params: { academicTerm } }
  );

// Requirements 76 and 77: save selected activity groups against the displayed draft version.
export const saveAdvisingCourseSlots = (studentId, academicTerm, courseId, version, groups) =>
  api.patch(
    `/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/courses/${encodeURIComponent(courseId)}/slots`,
    { academicTerm, version, ...groups }
  );

// Requirement 71: the draft version protects against concurrent course edits.
// Requirement 76: optional groups are saved together with the course (or not at all).
export const addAdvisingDraftCourse = (studentId, academicTerm, courseOffering, version, groups = {}) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/courses`, {
    academicTerm, courseOffering, version, ...groups,
  });

// Requirement 63: mandatory courses are selected like requirement 71 courses.
export const addAdvisingDraftMandatoryCourse = (studentId, academicTerm, courseOffering, version, groups = {}) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/mandatory-courses`, {
    academicTerm, courseOffering, version, ...groups,
  });

// Requirement 64: the Advisor and request status are set by the server.
export const requestMandatoryCourseRemoval = (studentId, courseId, reasonType, reason) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/mandatory-course-removal-requests`, {
    courseId, reasonType, reason,
  });

// Requirement 78: remove one assigned activity group from the current draft version.
export const removeAdvisingCourseSlot = (studentId, academicTerm, courseId, componentType, version) =>
  api.delete(
    `/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/courses/${encodeURIComponent(courseId)}/slots/${encodeURIComponent(componentType)}`,
    { data: { academicTerm, version } }
  );

// Requirement 72: draft version protects removals from overwriting concurrent edits.
export const removeAdvisingDraftCourse = (studentId, academicTerm, courseId, version) =>
  api.delete(
    `/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/courses/${encodeURIComponent(courseId)}`,
    { data: { academicTerm, version } }
  );

// Requirement 59: read-only advising summary (also available to Administrators).
export const getAdvisingSummary = (studentId) =>
  api.get(`/api/advising-students/${encodeURIComponent(studentId)}/advising-summary`);

// Requirement 60: the season must match the draft term; the version protects
// against concurrent draft edits.
export const addAdvisingBachelorProject = (studentId, academicTerm, season, version) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/bachelor-project`, {
    academicTerm, season, version,
  });

export const removeAdvisingBachelorProject = (studentId, academicTerm, version) =>
  api.delete(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/bachelor-project`, {
    data: { academicTerm, version },
  });

// Requirement 60: add or remove the bachelor offering in the draft like a course.
export const addAdvisingBachelorOffering = (studentId, academicTerm, bachelorOffering, version) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/bachelor-offering`, {
    academicTerm, bachelorOffering, version,
  });

export const removeAdvisingBachelorOffering = (studentId, academicTerm, version) =>
  api.delete(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/bachelor-offering`, {
    data: { academicTerm, version },
  });

// Clear every course, assigned group and this term's bachelor project from the
// open draft; the version protects against concurrent draft edits.
export const clearAdvisingDraft = (studentId, academicTerm, version) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/draft-schedule/clear`, {
    academicTerm, version,
  });

// Requirement 83: submit an itemized extra-hours request for Coordinator review.
export const requestAdvisingExtraHours = (studentId, academicTerm, version, items) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/extra-hours-requests`, {
    academicTerm, version, items,
  });

// Requirement 54. Without a student ID the signed-in advising student's own
// history is returned; the server rejects any other combination.
const historyPath = (studentId) =>
  studentId
    ? `/api/advising-students/${encodeURIComponent(studentId)}/academic-history`
    : "/api/advising-students/me/academic-history";

export const getAcademicHistory = (studentId) => api.get(historyPath(studentId));

// Requirement 55: transcript of one attended academic year. Without a year the
// server picks the most recent one; it also returns every attended year.
export const getTranscript = (studentId, academicYear) =>
  api.get(
    studentId
      ? `/api/advising-students/${encodeURIComponent(studentId)}/transcript`
      : "/api/advising-students/me/transcript",
    { params: academicYear ? { academicYear } : {} }
  );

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

export const getMyPaymentHistory = () => api.get("/api/advising-students/me/payment-history");

// Requirement 90: list and record only the student's intended settlement path.
export const getMyExtraHoursRequestsAwaitingChoice = () =>
  api.get("/api/advising-students/me/extra-hours-requests");

// Requirements 94-96: full decision and settlement history for the owner or advising staff.
export const getMyExtraHoursRequestHistory = () =>
  api.get("/api/advising-students/me/extra-hours-requests/history");

export const getAdvisingStudentExtraHoursRequestHistory = (studentId) =>
  api.get(`/api/advising-students/students/${encodeURIComponent(studentId)}/extra-hours-requests`);

export const withdrawExtraHoursRequest = (studentId, requestId) =>
  api.post(`/api/advising-students/students/${encodeURIComponent(studentId)}/extra-hours-requests/${encodeURIComponent(requestId)}/withdraw`);

export const getMyExtraHoursReceipt = (requestId) =>
  api.get(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/receipt`);

export const downloadMyExtraHoursReceipt = (requestId) =>
  api.get(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/receipt/pdf`, { responseType: "blob" });

// Requirement 91/93: load the selected checkout request directly by ID.
export const getMyExtraHoursRequestForCheckout = (requestId) =>
  api.get(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/checkout`);

export const saveMyExtraHoursSettlementChoice = (requestId, settlementIntent) =>
  api.patch(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/settlement-choice`, {
    settlementIntent,
  });

// Requirement 93: confirm the selected next-installment path and activate the approved grant.
export const confirmMyExtraHoursDeferredCharge = (requestId) =>
  api.post(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/deferred-charge/confirm`);

// Requirement 91: wallet is charged only by the wallet endpoint.
export const payMyExtraHoursRequest = (requestId, method) =>
  api.post(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/payment`, {
    method,
  });

// Requirements 91 and 93: Stripe Checkout creates a hosted test-mode session;
// card information is entered on Stripe and never sent to this application.
export const createMyExtraHoursStripeCheckout = (requestId) =>
  api.post(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/stripe-checkout-session`);

export const cancelMyExtraHoursStripeCheckout = (requestId) =>
  api.post(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/stripe-checkout-cancelled`);

export const getMyExtraHoursStripePaymentStatus = (requestId, sessionId) =>
  api.get(`/api/advising-students/me/extra-hours-requests/${encodeURIComponent(requestId)}/stripe-payment-status`, {
    params: { sessionId },
  });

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

// Requirements 81 and 82: the current term's advising schedule state, and what
// blocks processing it.
export const getScheduleProcessingStatus = (studentId) =>
  api.get(`/api/advising-students/${encodeURIComponent(studentId)}/schedule/processing`);

// Requirement 80: readiness is checked independently from final processing.
export const getScheduleReviewReadiness = (studentId) =>
  api.get(`/api/advising-students/${encodeURIComponent(studentId)}/schedule/review-readiness`);

export const markAdvisingScheduleReady = (studentId, academicTerm, version) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/schedule/ready-for-review`, { academicTerm, version });

// Requirement 81: finalize the schedule at the version that was reviewed.
export const processAdvisingSchedule = (studentId, academicTerm, version) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/schedule/process`, { academicTerm, version });

// Requirement 82: return a processed schedule to Draft with a required reason.
export const reopenAdvisingSchedule = (studentId, academicTerm, version, reason) =>
  api.post(`/api/advising-students/${encodeURIComponent(studentId)}/schedule/reopen`, { academicTerm, version, reason });

// Extra feature: GPA what-if simulator. Without a student ID the signed-in
// student's own record is used (advising or normal). Nothing is saved.
export const simulateGpaWhatIf = (studentId, hypotheticals = []) =>
  api.post(
    studentId
      ? `/api/advising-students/${encodeURIComponent(studentId)}/gpa-what-if`
      : "/api/advising-students/me/gpa-what-if",
    { hypotheticals }
  );
