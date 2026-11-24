const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

// A template selects one term-specific course offering. Catalogue course IDs
// and client-supplied credit hours are intentionally not part of this API.
const courseEntry = Joi.object({
  courseOffering: objectId.required(),
  lectureGroupNumber: Joi.number().integer().min(1).max(999),
  tutorialGroupNumber: Joi.number().integer().min(1).max(999),
  labGroupNumber: Joi.number().integer().min(1).max(999),
}).required();

const templateBody = Joi.object({
  academicTerm: objectId.required(),
  major: Joi.string().trim().uppercase().valid("CS", "DMET").required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  // groupNumber is the single canonical study-group value. The service stores
  // its string form in the legacy studyGroup field.
  groupNumber: Joi.number().integer().min(1).max(999).required(),
  name: Joi.string().trim().max(120).allow("", null),
  publicationStatus: Joi.string().trim().uppercase().valid("DRAFT", "PUBLISHED").required(),
  courses: Joi.array().items(courseEntry).max(100).required(),
}).required();

const templateListQuery = Joi.object({
  academicTerm: objectId,
  major: Joi.string().uppercase().valid("CS", "DMET"),
  semester: Joi.number().integer().min(1).max(10),
  studyGroup: Joi.string().trim().min(1).max(40),
  publicationStatus: Joi.string().uppercase().valid("DRAFT", "PUBLISHED"),
}).required();

module.exports = {
  validateTemplateBody: runValidation(templateBody, "body"),
  validateTemplateUpdateBody: runValidation(templateBody.keys({
    confirmAssignedSchedules: Joi.boolean().strict(),
  }), "body"),
  validateTemplateListQuery: runValidation(templateListQuery, "query"),
  validateTemplateParams: runValidation(
    Joi.object({ templateId: objectId.required() }).required(),
    "params",
    "Invalid standard schedule template identifier."
  ),
};
