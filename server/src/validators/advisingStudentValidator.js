const Joi = require("joi");
const { isValidPreferenceValue } = require("../utils/schedulingPreferenceValue");
const { objectId, studentId, academicYear, runValidation } = require("./commonValidator");

const WORKFLOW_STATUSES = [
  "NOT_STARTED",
  "DRAFT",
  "REOPENED",
  "READY_FOR_STUDENT_REVIEW",
  "CHANGE_REQUEST_PENDING",
  "PENDING_APPROVAL",
  "AWAITING_PAYMENT_CHOICE",
  "DEFERRED_TO_NEXT_INSTALLMENT",
  "READY_TO_PROCESS",
  "PROCESSED",
];

const PENDING_REQUEST_TYPES = ["SLOT_CHANGE", "MANDATORY_REMOVAL", "EXTRA_HOURS"];
const ADVISING_REASONS = [
  "PROBATION",
  "MORE_THAN_TWO_FAILED_COURSES",
  "UNATTENDED_COURSES",
  "UNDECLARED_MAJOR",
  "TRANSFER_STUDENT",
];

const listQuery = Joi.object({
  search: Joi.string().trim().max(100),
  advisor: Joi.alternatives().try(Joi.string().valid("me", "unassigned"), objectId),
  major: Joi.string().trim().uppercase().valid("CS", "DMET"),
  advisingReason: Joi.string().valid(...ADVISING_REASONS),
  scheduleStatus: Joi.string().valid(...WORKFLOW_STATUSES),
  pendingRequestType: Joi.string().valid("NONE", ...PENDING_REQUEST_TYPES),
}).required();

const preferenceSchema = Joi.object({
  type: Joi.string()
    .valid(
      "PREFERRED_DAY",
      "AVOIDED_DAY",
      "PREFERRED_TIME_RANGE",
      "AVOIDED_TIME_RANGE",
      "PREFERRED_GROUP",
      "DESIRED_DAY_OFF"
    )
    .required(),
  value: Joi.any().required().custom((value, helpers) => {
    const type = helpers.state.ancestors[0].type;
    if (isValidPreferenceValue(type, value)) return value;
    if (type === "PREFERRED_TIME_RANGE" || type === "AVOIDED_TIME_RANGE") {
      return helpers.message("Time slot preference must be one of the 5 predefined slots (First through Fifth slot).");
    }
    return helpers.error("any.invalid");
  }),
  priority: Joi.number().integer().min(1).max(100),
}).required();

const preferencesBody = Joi.object({
  preferences: Joi.array().items(preferenceSchema).max(50).required(),
  note: Joi.string().trim().max(2000).allow("", null).default(""),
}).required();

module.exports = {
  validatePaymentHistoryQuery: runValidation(Joi.object({}).required(), "query"),
  validateAdvisingListQuery: runValidation(listQuery, "query"),
  validateAdvisingStudentParams: runValidation(
    Joi.object({ studentId: studentId.required() }).required(),
    "params",
    "Invalid advising student identifier."
  ),
  // Requirement 95: read request history for one advising student; route IDs are validated separately.
  validateAdvisingStudentExtraHoursRequestParams: runValidation(
    Joi.object({ studentId: studentId.required(), requestId: objectId.required() }).required(),
    "params",
    "Invalid advising student or extra-hours request identifier."
  ),
  // Requirement 96: withdrawal has no client-owned fields; reject a supplied body.
  validateExtraHoursWithdrawalBody: runValidation(
    Joi.object({}).optional().messages({
      "object.unknown": "Extra-hours withdrawal does not accept request fields.",
    }),
    "body"
  ),
  // Requirement 75: the offering is scoped to the student and selected term by the service.
  validateAdvisingCourseOfferingParams: runValidation(
    Joi.object({
      studentId: studentId.required(),
      courseOfferingId: objectId.required(),
    }).required(),
    "params",
    "Invalid advising course offering identifier."
  ),
  validateTranscriptQuery: runValidation(
    Joi.object({ academicYear }).required(),
    "query"
  ),
  validateSchedulingPreferencesBody: runValidation(preferencesBody, "body"),
  // Requirement 62: only the displayed term is accepted from the client.
  // Draft ownership, status, entries and credit hours are set by the server.
  validateCreateAdvisingDraftBody: runValidation(
    Joi.object({ academicTerm: objectId.required() }).required(),
    "body"
  ),
  // Requirement 70: the selected academic term is the only supported filter.
  validateEligibleAdvisingCoursesQuery: runValidation(
    Joi.object({ academicTerm: objectId.required() }).required(),
    "query"
  ),
  // Requirement 71: course identity and hours are derived from the offering.
  validateAddAdvisingCourseBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      courseOffering: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
      // Requirement 76: optional groups chosen with the course; the course and
      // its groups are then saved together or not at all.
      lectureGroupNumber: Joi.number().integer().min(1).max(999).strict().allow(null),
      tutorialGroupNumber: Joi.number().integer().min(1).max(999).strict().allow(null),
      labGroupNumber: Joi.number().integer().min(1).max(999).strict().allow(null),
    }).required(),
    "body"
  ),
  // Requirement 64: the Advisor, student and request status are server-owned;
  // "OTHER" is kept only for requests recorded before the listed cases.
  validateMandatoryRemovalRequestBody: runValidation(
    Joi.object({
      courseId: objectId.required(),
      reasonType: Joi.string()
        .valid("MAKEUP_ELIGIBILITY", "DEFERRAL_OVER_157_HOURS", "RESTRICTED_PAIR_CONFLICT")
        .required(),
      reason: Joi.string().trim().min(1).max(2000).required(),
    }).required(),
    "body"
  ),
  // Requirement 72: course identity comes from the route; schedule state stays server-owned.
  validateRemoveAdvisingCourseBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
    }).required(),
    "body"
  ),
  // Requirements 76 and 77: group numbers are optional so one component can
  // change independently; the service validates the final complete selection.
  validateAdvisingCourseSlotsBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).strict().required(),
      lectureGroupNumber: Joi.number().integer().min(1).max(999).strict().allow(null),
      tutorialGroupNumber: Joi.number().integer().min(1).max(999).strict().allow(null),
      labGroupNumber: Joi.number().integer().min(1).max(999).strict().allow(null),
    }).or("lectureGroupNumber", "tutorialGroupNumber", "labGroupNumber").required(),
    "body"
  ),
  // Requirement 60: the season is checked against the draft term by the server;
  // who added the project and when are server-owned.
  validateAddBachelorProjectBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      season: Joi.string().valid("WINTER", "SPRING").required(),
      version: Joi.number().integer().min(1).strict().required(),
    }).required(),
    "body"
  ),
  // Requirement 60: the bachelor offering is chosen like a course offering.
  validateAddBachelorOfferingBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      bachelorOffering: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
    }).required(),
    "body"
  ),
  validateRemoveBachelorProjectBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
    }).required(),
    "body"
  ),
  // Clearing a draft: the displayed term and the current draft version.
  validateClearAdvisingDraftBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
    }).required(),
    "body"
  ),
  // Requirement 80: accept only the displayed term and a safe persisted version.
  validateReviewReadinessQuery: runValidation(Joi.object({}).required(), "query"),
  validateMarkReadyForReviewBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).strict().required(),
    }).required(),
    "body"
  ),
  // Requirement 81: process the current term's advising schedule at a known version.
  validateProcessScheduleBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
    }).required(),
    "body"
  ),
  // Requirement 82: reopening a processed schedule requires a reason.
  validateReopenScheduleBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
      reason: Joi.string().trim().min(1).max(1000).required().messages({
        "string.empty": "A reason is required to reopen the schedule.",
        "any.required": "A reason is required to reopen the schedule.",
        "string.max": "The reason must be at most 1000 characters.",
      }),
    }).required(),
    "body"
  ),
  // Requirement 83: course identity and price category are resolved by the server.
  validateExtraHoursRequestBody: runValidation(
    Joi.object({
      academicTerm: objectId.required(),
      version: Joi.number().integer().min(1).strict().required(),
      items: Joi.array().items(Joi.object({
        course: objectId.required(),
        requestedHours: Joi.number().integer().min(1).max(8).strict().required(),
      }).required()).min(1).max(20).required(),
    }).required(),
    "body"
  ),
  // Requirement 90: record the student's high-level settlement intent only.
  validateExtraHoursSettlementChoiceParams: runValidation(
    Joi.object({ requestId: objectId.required() }).required(),
    "params",
    "Invalid extra-hours request identifier."
  ),
  validateExtraHoursSettlementChoiceBody: runValidation(
    Joi.object({
      settlementIntent: Joi.string().valid("PAY_NOW", "NEXT_INSTALLMENT").required(),
    }).required(),
    "body"
  ),
  // Requirement 91: this endpoint debits only the student's wallet; Stripe has its own route.
  validateExtraHoursPaymentBody: runValidation(
    Joi.object({
      method: Joi.string().valid("WALLET").required(),
    }).required(),
    "body"
  ),
  validateStripeCheckoutBody: runValidation(
    Joi.object({}).default({}),
    "body",
    "Stripe checkout requests must not contain payment or card details."
  ),
  validateStripePaymentStatusQuery: runValidation(
    Joi.object({
      sessionId: Joi.string().pattern(/^cs_test_[A-Za-z0-9]+$/).required(),
    }).required(),
    "query",
    "Invalid Stripe test checkout session."
  ),
  // Requirement 78: component type is explicit so one activity group is removed at a time.
  validateRemoveAdvisingCourseSlotParams: runValidation(
    Joi.object({
      studentId: studentId.required(),
      courseId: objectId.required(),
      componentType: Joi.string().valid("LECTURE", "TUTORIAL", "LAB").required(),
    }).required(),
    "params",
    "Invalid advising course slot identifier."
  ),
  validateAdvisingCourseParams: runValidation(
    Joi.object({
      studentId: studentId.required(),
      courseId: objectId.required(),
    }).required(),
    "params",
    "Invalid advising course identifier."
  ),
};
