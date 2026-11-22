const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");
const { SLOT_START_TIMES, SLOT_END_TIMES } = require("../constants/slotTimes");

const MAJORS = ["CS", "DMET"];
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

// Requirement 60: a bachelor catalogue project. Server-owned fields are not accepted.
const projectBody = Joi.object({
  code: Joi.string().trim().uppercase().pattern(/^BP-\d{3}$/).required()
    .messages({ "string.pattern.base": "Project codes use BP- followed by three digits, for example BP-001." }),
  title: Joi.string().trim().min(3).max(200).required(),
  description: Joi.string().trim().min(10).max(5000).required(),
  supervisor: Joi.object({
    fullName: Joi.string().trim().min(3).max(120).required(),
    email: Joi.string().trim().lowercase().pattern(/^[^\s@]+@guc\.edu\.eg$/).allow("").messages({
      "string.pattern.base": "The supervisor email must be a GUC staff address ending in @guc.edu.eg.",
    }),
  }).required(),
  majors: Joi.array().items(Joi.string().trim().uppercase().valid(...MAJORS)).min(1).unique().required(),
}).required();

// Requirement 60: weekly supervisor meetings on approved slots.
const meeting = Joi.object({
  day: Joi.string().trim().uppercase().valid(...DAYS).required(),
  startTime: Joi.string().valid(...SLOT_START_TIMES).required(),
  endTime: Joi.string().valid(...SLOT_END_TIMES).required(),
  location: Joi.string().trim().max(100).allow(""),
}).required();
const meetings = Joi.array().items(meeting).min(1).max(5).required();

const idParams = runValidation(Joi.object({ id: objectId.required() }).required(), "params", "Invalid identifier.");

module.exports = {
  validateNormalBachelorAssignmentBody: runValidation(Joi.object({
    academicTerm: objectId.required(),
    bachelorOffering: objectId.required(),
    version: Joi.number().integer().min(0).strict().required(),
  }).required(), "body"),
  validateNormalBachelorRemovalBody: runValidation(Joi.object({
    academicTerm: objectId.required(),
    version: Joi.number().integer().min(1).strict().required(),
  }).required(), "body"),
  validateBachelorProjectListQuery: runValidation(
    Joi.object({
      major: Joi.string().trim().uppercase().valid(...MAJORS),
      search: Joi.string().trim().max(100).allow(""),
    }).required(),
    "query"
  ),
  validateBachelorIdParams: idParams,
  validateBachelorProjectBody: runValidation(projectBody, "body"),
  validateBachelorOfferingListQuery: runValidation(
    Joi.object({ academicTerm: objectId }).required(),
    "query"
  ),
  validateCreateBachelorOfferingBody: runValidation(
    Joi.object({ bachelorProject: objectId.required(), academicTerm: objectId.required(), meetings }).required(),
    "body"
  ),
  // The project and term identify an offering and cannot change.
  validateUpdateBachelorOfferingBody: runValidation(Joi.object({ meetings }).required(), "body"),
  validateBachelorOfferingPublicationBody: runValidation(
    Joi.object({ publicationStatus: Joi.string().valid("DRAFT", "PUBLISHED").required() }).required(),
    "body"
  ),
};
