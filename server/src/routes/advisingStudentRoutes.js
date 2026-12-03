const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  getAdvisingStudents,
  getAdvisingStudent,
  getAdvisingSummary,
  createStudentDraft,
  getStudentAdvisingCourseSlots,
  saveStudentDraftCourseSlots,
  removeStudentDraftCourseSlot,
  getStudentEligibleCourses,
  addStudentDraftCourse,
  addStudentDraftMandatoryCourse,
  removeStudentDraftCourse,
  createExtraHoursRequest,
  addStudentBachelorProject,
  removeStudentBachelorProject,
  addStudentBachelorOffering,
  removeStudentBachelorOffering,
  clearStudentDraft,
  getStudentAcademicHistory,
  getStudentTranscript,
  downloadTranscriptPdf,
  getMyWallet,
  getStudentSchedulingPreferences,
  updateStudentSchedulingPreferences,
  requireActiveAdvisor,
} = require("../controllers/advisingStudentController");
const { createRemovalRequest } = require("../controllers/mandatoryCourseRemovalController");
const { simulateStudentGpaWhatIf } = require("../controllers/gpaWhatIfController");
const { validateGpaWhatIfBody } = require("../validators/gpaWhatIfValidator");
const {
  getProcessingStatus,
  processSchedule,
  reopenSchedule,
} = require("../controllers/advisingScheduleProcessingController");
const { getReviewReadiness, markReadyForReview } = require("../controllers/advisingScheduleReviewController");
const {
  listMyExtraHoursRequestsAwaitingChoice,
  getMyExtraHoursRequestForCheckoutPage,
  saveMyExtraHoursSettlementChoice,
  confirmMyExtraHoursDeferredCharge,
  payMyExtraHoursRequest,
} = require("../controllers/extraHoursSettlementChoiceController");
const {
  createMyExtraHoursStripeCheckout,
  cancelMyExtraHoursStripeCheckout,
  getMyExtraHoursStripePaymentStatus,
} = require("../controllers/extraHoursStripePaymentController");
const {
  validateAdvisingListQuery,
  validateAdvisingStudentParams,
  validateAdvisingStudentExtraHoursRequestParams,
  validateExtraHoursWithdrawalBody,
  validateTranscriptQuery,
  validateSchedulingPreferencesBody,
  validateCreateAdvisingDraftBody,
  validateAdvisingCourseOfferingParams,
  validateEligibleAdvisingCoursesQuery,
  validateAddAdvisingCourseBody,
  validateRemoveAdvisingCourseBody,
  validateRemoveAdvisingCourseSlotParams,
  validateAdvisingCourseSlotsBody,
  validateMandatoryRemovalRequestBody,
  validateAdvisingCourseParams,
  validateExtraHoursRequestBody,
  validateAddBachelorProjectBody,
  validateRemoveBachelorProjectBody,
  validateAddBachelorOfferingBody,
  validateClearAdvisingDraftBody,
  validateExtraHoursSettlementChoiceParams,
  validateExtraHoursSettlementChoiceBody,
  validateExtraHoursPaymentBody,
  validateStripeCheckoutBody,
  validateStripePaymentStatusQuery,
  validateProcessScheduleBody,
  validateReopenScheduleBody,
  validateReviewReadinessQuery,
  validateMarkReadyForReviewBody,
} = require("../validators/advisingStudentValidator");

const router = express.Router();
const { listMyPaymentHistory } = require("../controllers/paymentHistoryController");
const { validatePaymentHistoryQuery } = require("../validators/advisingStudentValidator");
const { listMyAcceptedGraduationPlans, getBuilder, saveBuilderPlan, createExitExamRequest, listMyAdvisorPlans, getAdvisorPlanDetail, deleteDraft } = require("../controllers/graduationPlanController");
const { validateMyGraduationPlansQuery, validateSaveGraduationPlanBody, validateCreateExitExamRequestBody, validateGraduationPlanIdParams } = require("../validators/graduationPlanValidator");
const { listMyExitExamRequests } = require("../controllers/exitExamRequestController");
const { validateMyExitExamRequestsQuery } = require("../validators/exitExamRequestValidator");
const {
  listMyExtraHoursRequestHistory,
  listAdvisingStudentExtraHoursRequestHistory,
  withdrawExtraHoursRequest,
  getMyExtraHoursReceiptPage,
  downloadMyExtraHoursReceipt,
} = require("../controllers/extraHoursRequestController");

router.use(authMiddleware);

// Requirement 114: registered before student-ID routes; no student selector is accepted.
router.get("/me/graduation-plans", requireRole("STUDENT"), validateMyGraduationPlansQuery, listMyAcceptedGraduationPlans);

// Advisors can see all of their own drafts and submitted graduation plans.
router.get("/graduation-plans", requireRole("ADVISOR"), requireActiveAdvisor, listMyAdvisorPlans);
router.get("/graduation-plans/:planId", requireRole("ADVISOR"), requireActiveAdvisor, validateGraduationPlanIdParams, getAdvisorPlanDetail);
router.delete("/graduation-plans/:planId", requireRole("ADVISOR"), requireActiveAdvisor, validateGraduationPlanIdParams, deleteDraft);

// Requirement 103: Advisors build and privately save plans for advising students.
router.get(
  "/:studentId/graduation-plan",
  requireRole("ADVISOR"), requireActiveAdvisor, validateAdvisingStudentParams, getBuilder
);
router.put(
  "/:studentId/graduation-plan",
  requireRole("ADVISOR"), requireActiveAdvisor, validateAdvisingStudentParams,
  validateSaveGraduationPlanBody, saveBuilderPlan
);
router.post(
  "/:studentId/exit-exam-requests",
  requireRole("ADVISOR"), requireActiveAdvisor, validateAdvisingStudentParams,
  validateCreateExitExamRequestBody, createExitExamRequest
);

// Requirement 115: own history only, before the student-ID routes.
router.get("/me/exit-exam-requests", requireRole("STUDENT"), validateMyExitExamRequestsQuery, listMyExitExamRequests);

// Requirements 50-52: every Advisor sees every advising student, including
// those assigned to other Advisors, narrowed by optional search and filters
// (?search, advisor, major, advisingReason, scheduleStatus, pendingRequestType).
// Coordinators use the same list to reach a student (requirements 54, 58, 61).
router.get(
  "/",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingListQuery,
  getAdvisingStudents
);

// Requirements 54 and 56 for the signed-in advising student. Registered before
// "/:studentId" so "me" is never read as a student ID.
router.get("/me/academic-history", requireRole("STUDENT"), getStudentAcademicHistory);
router.get("/me/academic-history/pdf", requireRole("STUDENT"), downloadTranscriptPdf);

// Extra feature: GPA what-if simulator for the signed-in student (advising or
// normal). Read-only; POST only because the planned grades travel in the body.
router.post("/me/gpa-what-if", requireRole("STUDENT"), validateGpaWhatIfBody, simulateStudentGpaWhatIf);

// Requirement 55: transcript of one attended academic year (?academicYear=2024/2025).
router.get(
  "/me/transcript",
  requireRole("STUDENT"),
  validateTranscriptQuery,
  getStudentTranscript
);

// Requirement 89: signed-in advising student views their wallet balance and transaction history.
router.get("/me/wallet", requireRole("STUDENT"), getMyWallet);

router.get("/me/payment-history", requireRole("STUDENT"), validatePaymentHistoryQuery, listMyPaymentHistory);

// Requirements 94-95: Advising Students can review their own request history
// and view or download the matching receipt or deferred-payment confirmation.
router.get(
  "/me/extra-hours-requests/history",
  requireRole("STUDENT"),
  validatePaymentHistoryQuery,
  listMyExtraHoursRequestHistory
);
router.get(
  "/me/extra-hours-requests/:requestId/receipt",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validatePaymentHistoryQuery,
  getMyExtraHoursReceiptPage
);
router.get(
  "/me/extra-hours-requests/:requestId/receipt/pdf",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validatePaymentHistoryQuery,
  downloadMyExtraHoursReceipt
);

// Requirement 90: an Advising Student sees and records their own high-level
// settlement intent without completing a payment or deferred charge.
router.get(
  "/me/extra-hours-requests",
  requireRole("STUDENT"),
  listMyExtraHoursRequestsAwaitingChoice
);
router.get(
  "/me/extra-hours-requests/:requestId/checkout",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  getMyExtraHoursRequestForCheckoutPage
);
router.patch(
  "/me/extra-hours-requests/:requestId/settlement-choice",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validateExtraHoursSettlementChoiceBody,
  saveMyExtraHoursSettlementChoice
);
// Requirement 93: confirm the deferred charge as a single transaction, linked
// to the next installment and made available to schedule eligibility checks.
router.post(
  "/me/extra-hours-requests/:requestId/deferred-charge/confirm",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  confirmMyExtraHoursDeferredCharge
);
// Requirement 91: wallet payment remains local; Stripe test checkout starts
// through its own server-created, test-mode-only Checkout Session.
router.post(
  "/me/extra-hours-requests/:requestId/payment",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validateExtraHoursPaymentBody,
  payMyExtraHoursRequest
);
// Requirements 91 and 93: create/resume a Stripe test checkout session.
router.post(
  "/me/extra-hours-requests/:requestId/stripe-checkout-session",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validateStripeCheckoutBody,
  createMyExtraHoursStripeCheckout
);
router.post(
  "/me/extra-hours-requests/:requestId/stripe-checkout-cancelled",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validateStripeCheckoutBody,
  cancelMyExtraHoursStripeCheckout
);
router.get(
  "/me/extra-hours-requests/:requestId/stripe-payment-status",
  requireRole("STUDENT"),
  validateExtraHoursSettlementChoiceParams,
  validateStripePaymentStatusQuery,
  getMyExtraHoursStripePaymentStatus
);

// Requirement 57: signed-in advising student views/submits their scheduling preferences.
router.get(
  "/me/scheduling-preferences",
  requireRole("STUDENT"),
  getStudentSchedulingPreferences
);
router.post(
  "/me/scheduling-preferences",
  requireRole("STUDENT"),
  validateSchedulingPreferencesBody,
  updateStudentSchedulingPreferences
);
router.put(
  "/me/scheduling-preferences",
  requireRole("STUDENT"),
  validateSchedulingPreferencesBody,
  updateStudentSchedulingPreferences
);

// Requirement 53: advising details of one student, by GUC student ID.
router.get(
  "/:studentId",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  getAdvisingStudent
);

// Requirement 59: advising reason, credit-hour allowance, derived schedule
// status and bachelor-project eligibility. Read-only, so Administrators may
// view it; inactive or removed Advisors may not.
router.get(
  "/:studentId/advising-summary",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  getAdvisingSummary
);

// Requirement 62: create one open draft using the existing advising access
// rules. Incomplete drafts remain hidden by the student schedule endpoints.
router.post(
  "/:studentId/draft-schedule",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateCreateAdvisingDraftBody,
  createStudentDraft
);

// Requirement 80: validate a completed draft before sharing it with the student.
router.get(
  "/:studentId/schedule/review-readiness",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateReviewReadinessQuery,
  getReviewReadiness
);
router.post(
  "/:studentId/schedule/ready-for-review",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateMarkReadyForReviewBody,
  markReadyForReview
);

// Requirements 81 and 82: the current term's advising schedule can be processed
// once nothing blocks it, and a processed schedule can be reopened with a reason.
router.get(
  "/:studentId/schedule/processing",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  getProcessingStatus
);
router.post(
  "/:studentId/schedule/process",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateProcessScheduleBody,
  processSchedule
);
router.post(
  "/:studentId/schedule/reopen",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateReopenScheduleBody,
  reopenSchedule
);

// Requirement 71: add a course without assigning or reserving activity slots.
router.post(
  "/:studentId/draft-schedule/courses",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateAddAdvisingCourseBody,
  addStudentDraftCourse
);

// Requirement 63: select a mandatory course, before other courses, using the
// same body, allowance and extra-hours rules as requirement 71.
router.post(
  "/:studentId/draft-schedule/mandatory-courses",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateAddAdvisingCourseBody,
  addStudentDraftMandatoryCourse
);

// Requirement 64: an active Advisor asks the Coordinator to remove one of the
// student's current mandatory courses, giving one of the listed reasons.
router.post(
  "/:studentId/mandatory-course-removal-requests",
  requireRole("ADVISOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateMandatoryRemovalRequestBody,
  createRemovalRequest
);

// Requirements 76 and 77: assign or change the selected course's slot groups.
router.patch(
  "/:studentId/draft-schedule/courses/:courseId/slots",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingCourseParams,
  validateAdvisingCourseSlotsBody,
  saveStudentDraftCourseSlots
);

// Requirement 78: remove one assigned lecture, tutorial or lab group from a draft.
router.delete(
  "/:studentId/draft-schedule/courses/:courseId/slots/:componentType",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateRemoveAdvisingCourseSlotParams,
  validateRemoveAdvisingCourseBody,
  removeStudentDraftCourseSlot
);

// Requirement 72: remove only a selected non-mandatory course from a draft.
router.delete(
  "/:studentId/draft-schedule/courses/:courseId",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingCourseParams,
  validateRemoveAdvisingCourseBody,
  removeStudentDraftCourse
);

// Requirement 60: add the bachelor project to an eligible student's open draft
// for the draft term's Winter or Spring season, or remove it before any
// companion course or extra-hours request depends on it.
router.post(
  "/:studentId/draft-schedule/bachelor-project",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateAddBachelorProjectBody,
  addStudentBachelorProject
);
router.delete(
  "/:studentId/draft-schedule/bachelor-project",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateRemoveBachelorProjectBody,
  removeStudentBachelorProject
);

// Requirement 60: once the project is taken this term, add or remove the chosen
// bachelor offering (project with weekly meetings) like a course.
router.post(
  "/:studentId/draft-schedule/bachelor-offering",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateAddBachelorOfferingBody,
  addStudentBachelorOffering
);
router.delete(
  "/:studentId/draft-schedule/bachelor-offering",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateRemoveBachelorProjectBody,
  removeStudentBachelorOffering
);

// Clear every course, assigned group and this term's bachelor project from an
// open draft so the selection can start again (mandatory courses first).
router.post(
  "/:studentId/draft-schedule/clear",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateClearAdvisingDraftBody,
  clearStudentDraft
);

// Requirement 83: an active Advisor may request extra hours for an advising
// student's current draft; the Coordinator decision and settlement are separate steps.
router.post(
  "/:studentId/extra-hours-requests",
  requireRole("ADVISOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateExtraHoursRequestBody,
  createExtraHoursRequest
);

// Requirements 95-96: Advising staff can view a student's complete request
// history; only the submitting Advisor may withdraw a request before approval.
router.get(
  "/students/:studentId/extra-hours-requests",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validatePaymentHistoryQuery,
  listAdvisingStudentExtraHoursRequestHistory
);
router.post(
  "/students/:studentId/extra-hours-requests/:requestId/withdraw",
  requireRole("ADVISOR"),
  requireActiveAdvisor,
  validateAdvisingStudentExtraHoursRequestParams,
  validateExtraHoursWithdrawalBody,
  withdrawExtraHoursRequest
);

// Requirement 70: view the selected term's eligible non-mandatory courses.
router.get(
  "/:studentId/eligible-courses",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateEligibleAdvisingCoursesQuery,
  getStudentEligibleCourses
);

// Requirement 75: view the selected eligible offering's slots and current capacities.
router.get(
  "/:studentId/eligible-courses/:courseOfferingId/slots",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingCourseOfferingParams,
  validateEligibleAdvisingCoursesQuery,
  getStudentAdvisingCourseSlots
);

// Requirements 54 and 56 for Advisors and Coordinators, by GUC student ID.
router.get(
  "/:studentId/academic-history",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  getStudentAcademicHistory
);
router.get(
  "/:studentId/transcript",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateTranscriptQuery,
  getStudentTranscript
);
router.get(
  "/:studentId/academic-history/pdf",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  downloadTranscriptPdf
);

// Extra feature: GPA what-if simulator for Advisors and Coordinators, with the
// same access rule as the academic history above.
router.post(
  "/:studentId/gpa-what-if",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateGpaWhatIfBody,
  simulateStudentGpaWhatIf
);

// Requirement 57: Advisors and Coordinators view/update student scheduling preferences.
router.get(
  "/:studentId/scheduling-preferences",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  getStudentSchedulingPreferences
);
router.post(
  "/:studentId/scheduling-preferences",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateSchedulingPreferencesBody,
  updateStudentSchedulingPreferences
);
router.put(
  "/:studentId/scheduling-preferences",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  validateAdvisingStudentParams,
  validateSchedulingPreferencesBody,
  updateStudentSchedulingPreferences
);

module.exports = router;
