const Joi = require("joi");
const { runValidation } = require("./commonValidator");

// Requirement 114: identity and acceptance status are always server-owned.
const validateMyGraduationPlansQuery = runValidation(Joi.object({
  page: Joi.number().integer().min(1).max(1000000).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
}).required(), "query");

const validateSaveGraduationPlanBody = runValidation(Joi.object({
  action: Joi.string().valid("DRAFT", "SUBMIT").required(),
  terms: Joi.array().items(Joi.object({
    academicTerm: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
    courses: Joi.array().items(Joi.object({
      courseId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
      viaExitExam: Joi.boolean().default(false),
    }).unknown(false)).required(),
  }).unknown(false)).required(),
}).unknown(false).required(), "body");

const validateGraduationPlanIdParams = runValidation(Joi.object({
  planId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
}).required(), "params");

module.exports = { validateMyGraduationPlansQuery, validateSaveGraduationPlanBody, validateGraduationPlanIdParams };
