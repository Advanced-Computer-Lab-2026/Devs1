const Joi = require("joi");
const { emailSchema } = require("./authValidator");
const { objectId, studentId, runValidation } = require("./commonValidator");

const gucEmail = Joi.string()
  .trim()
  .lowercase()
  .email({ tlds: false })
  .custom((value, helpers) => {
    if (!value.endsWith("@guc.edu.eg")) return helpers.error("string.gucEmail");
    return value;
  })
  .messages({ "string.gucEmail": "A valid GUC email address is required." });

const studentListQuery = Joi.object({
  search: Joi.string().trim().max(100),
  studentType: Joi.string().trim().uppercase().valid("NORMAL", "ADVISING"),
  advisor: Joi.string().trim().min(1).max(120),
  major: Joi.string().trim().uppercase().valid("CS", "DMET"),
  currentSemester: Joi.number().integer().min(1).max(10),
  academicStanding: Joi.string().trim().uppercase().valid("PROBATION", "GOOD_ACADEMIC_STANDING"),
  workflowStatus: Joi.string().trim().max(80),
  blockingStep: Joi.string().trim().max(160),
  accountStatus: Joi.string().trim().uppercase().valid("ACTIVE", "INACTIVE"),
}).required();

const studentParams = Joi.object({ studentId: studentId.required() }).required();

const validateStudentListQuery = runValidation(studentListQuery, "query");
const validateStudentParams = runValidation(studentParams, "params", "Invalid student identifier.");
const validateUserParams = runValidation(
  Joi.object({ userId: objectId.required() }).required(),
  "params",
  "Invalid user identifier."
);
const validateAdvisorLookupQuery = runValidation(
  Joi.object({ email: gucEmail.required() }).required(),
  "query"
);
const validateAdvisorEmailBody = runValidation(
  Joi.object({ email: gucEmail.required() }).required(),
  "body"
);
const validateAccountStatusBody = runValidation(
  Joi.object({ accountStatus: Joi.string().valid("ACTIVE", "INACTIVE").required() }).required(),
  "body"
);
const validateTemplateAssignmentBody = runValidation(
  Joi.object({ templateId: objectId.required() }).required(),
  "body"
);

// Requirement 69: the server owns the student, course, decision time and actor.
const validateRemovalRequestParams = runValidation(
  Joi.object({ requestId: objectId.required() }).required(),
  "params",
  "Invalid removal request identifier."
);
const validateRemovalDecisionBody = runValidation(
  Joi.object({
    status: Joi.string().valid("APPROVED", "REJECTED").required(),
    responseNote: Joi.string().trim().min(1).max(2000).required(),
  }).required(),
  "body"
);

// Requirements 65-67: search by student ID, course code or Advisor name/email,
// and filter by Advisor, status and an inclusive submission date range.
const validateRemovalRequestListQuery = runValidation(
  Joi.object({
    search: Joi.string().trim().max(100).allow(""),
    advisor: objectId,
    status: Joi.string().trim().uppercase().valid("PENDING", "APPROVED", "REJECTED"),
    submittedFrom: Joi.date().iso(),
    submittedTo: Joi.date().iso().when("submittedFrom", {
      is: Joi.exist(),
      then: Joi.date().min(Joi.ref("submittedFrom")).messages({
        "date.min": "The submission end date must not be before the start date.",
      }),
    }),
  }).required(),
  "query"
);

// Requirements 85-86: search by student ID and filter using stored request state.
const validateExtraHoursRequestListQuery = runValidation(
  Joi.object({
    studentId: Joi.string().trim().max(8).pattern(/^[0-9-]+$/).allow("").messages({
      "string.pattern.base": "Student ID search must contain only digits and hyphens.",
    }),
    requestingAdvisor: Joi.string().trim().min(1).max(120),
    decisionStatus: Joi.string().trim().uppercase().valid("PENDING", "APPROVED", "REJECTED"),
    settlementOption: Joi.string().trim().uppercase().valid("NOT_SELECTED", "WALLET", "GATEWAY", "DEFERRED"),
    settlementStatus: Joi.string().trim().uppercase().valid(
      "NONE",
      "AWAITING_PAYMENT_CHOICE",
      "PAID",
      "DEFERRED_TO_NEXT_INSTALLMENT",
      "FAILED",
      "CANCELLED",
      "REFUNDED"
    ),
  }).required(),
  "query"
);

// Requirement 87: the Coordinator supplies a final decision and response note.
const validateExtraHoursRequestParams = runValidation(
  Joi.object({ requestId: objectId.required() }).required(),
  "params",
  "Invalid extra-hours request identifier."
);
const validateExtraHoursDecisionBody = runValidation(
  Joi.object({
    status: Joi.string().valid("APPROVED", "REJECTED").required(),
    responseNote: Joi.string().trim().min(1).max(2000).required(),
  }).required(),
  "body"
);

const validateExitExamRequestParams = runValidation(
  Joi.object({ requestId: objectId.required() }).required(),
  "params",
  "Invalid exit-exam request identifier."
);
const validateExitExamDecisionBody = runValidation(
  Joi.object({
    status: Joi.string().valid("APPROVED", "REJECTED").required(),
    responseNote: Joi.string().trim().min(1).max(2000).required(),
  }).required(),
  "body"
);

// Requirement 122: the pending-work dashboard takes no query parameters.
const validatePendingWorkQuery = runValidation(Joi.object({}).required(), "query");
// Requirement 124: inclusive UTC calendar dates, not timestamps or rolled-over dates.
const historyDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value : helpers.error("any.invalid");
}).messages({ "any.invalid": "Enter a valid calendar date in YYYY-MM-DD format." });

const validateScheduleHistoryQuery = runValidation(Joi.object({
  search: Joi.string().trim().max(100).pattern(/^[^\u0000]*$/).allow("")
    .messages({ "string.pattern.base": "Search must not contain null characters." }),
  action: Joi.string().valid("PROCESSED", "REOPENED"),
  occurredFrom: historyDate,
  occurredTo: historyDate,
}).custom((value, helpers) => (
  value.occurredFrom && value.occurredTo && value.occurredTo < value.occurredFrom
    ? helpers.error("dateRange.order") : value
)).messages({ "dateRange.order": "The end date must be on or after the start date." }).required(), "query");

const validateUserLookupQuery = runValidation(Joi.object({
  email: emailSchema.required(),
}).required(), "query");

module.exports = {
  validateUserLookupQuery,
  validatePendingWorkQuery,
  validateScheduleHistoryQuery,
  validateStudentListQuery,
  validateStudentParams,
  validateUserParams,
  validateAdvisorLookupQuery,
  validateAdvisorEmailBody,
  validateAccountStatusBody,
  validateTemplateAssignmentBody,
  validateRemovalRequestParams,
  validateRemovalDecisionBody,
  validateRemovalRequestListQuery,
  validateExtraHoursRequestListQuery,
  validateExtraHoursRequestParams,
  validateExtraHoursDecisionBody,
  validateExitExamRequestParams,
  validateExitExamDecisionBody,
};
