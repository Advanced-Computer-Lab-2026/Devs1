const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

// Requirement 114: identity and acceptance status are always server-owned.
const validateMyGraduationPlansQuery = runValidation(Joi.object({
  page: Joi.number().integer().min(1).max(1000000).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
}).required(), "query");

const planTerms = Joi.array().items(Joi.object({
  academicTerm: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
  courses: Joi.array().items(Joi.object({
    courseId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
    viaExitExam: Joi.boolean().default(false),
  }).unknown(false)).required(),
}).unknown(false)).required();

const validateSaveGraduationPlanBody = runValidation(Joi.object({
  action: Joi.string().valid("DRAFT", "SUBMIT").required(),
  terms: planTerms,
}).unknown(false).required(), "body");

const validateGraduationExitExamBody = runValidation(Joi.object({
  courseId: objectId.required(),
  reason: Joi.string().trim().max(2000).required(),
  terms: planTerms.max(3),
}).unknown(false).required(), "body");

const validateGraduationPlanIdParams = runValidation(Joi.object({
  planId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
}).required(), "params");

const validateCoordinatorGraduationPlansQuery = runValidation(Joi.object({
  search: Joi.string().trim().max(100).allow(""),
  status: Joi.string().valid("SUBMITTED", "ACCEPTED", "REJECTED"),
  advisor: objectId,
  submittedFrom: Joi.date().iso(),
  submittedTo: Joi.date().iso().when("submittedFrom", {
    is: Joi.exist(),
    then: Joi.date().min(Joi.ref("submittedFrom")).messages({
      "date.min": "The submission end date must not be before the start date.",
    }),
  }),
}).required(), "query");

const validateCoordinatorGraduationDecisionBody = runValidation(Joi.object({
  status: Joi.string().valid("ACCEPTED", "REJECTED").required(),
  responseNote: Joi.string().trim().min(1).max(2000).required(),
}).required(), "body");

const validateCoordinatorExitExamDecisionBody = runValidation(Joi.object({
  status: Joi.string().valid("ACCEPTED", "REJECTED").required(),
  responseNote: Joi.string().trim().max(2000).required(),
  planStatus: Joi.when("status", {
    is: "REJECTED",
    then: Joi.string().valid("REJECTED"),
    otherwise: Joi.string().valid("ACCEPTED", "REJECTED"),
  }),
  planResponseNote: Joi.when("planStatus", {
    is: Joi.exist(),
    then: Joi.string().trim().max(2000).required(),
    otherwise: Joi.when("status", {
      is: "REJECTED",
      then: Joi.string().trim().max(2000).required(),
      otherwise: Joi.forbidden(),
    }),
  }),
}).required(), "body");

module.exports = {
  validateMyGraduationPlansQuery,
  validateSaveGraduationPlanBody,
  validateGraduationExitExamBody,
  validateGraduationPlanIdParams,
  validateCoordinatorGraduationPlansQuery,
  validateCoordinatorGraduationDecisionBody,
  validateCoordinatorExitExamDecisionBody,
};
