const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

const courseEntry = Joi.object({
  course: objectId.required(),
  courseOffering: objectId.required(),
  lectureGroupNumber: Joi.number().integer().min(1).max(999),
  tutorialGroupNumber: Joi.number().integer().min(1).max(999),
  labGroupNumber: Joi.number().integer().min(1).max(999),
  creditHours: Joi.number().integer().min(0).max(8),
}).required();

const templateBody = Joi.object({
  academicTerm: objectId.required(),
  major: Joi.string().uppercase().valid("CS", "DMET").required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  studyGroup: Joi.string().trim().min(1).max(40),
  groupNumber: Joi.number().integer().min(1).max(999),
  name: Joi.string().trim().max(120).allow("", null),
  publicationStatus: Joi.string().uppercase().valid("DRAFT", "PUBLISHED").default("DRAFT"),
  courses: Joi.array().items(courseEntry).max(100).default([]),
})
  .or("studyGroup", "groupNumber")
  .required();

const templateListQuery = Joi.object({
  academicTerm: objectId,
  major: Joi.string().uppercase().valid("CS", "DMET"),
  semester: Joi.number().integer().min(1).max(10),
  studyGroup: Joi.string().trim().min(1).max(40),
  publicationStatus: Joi.string().uppercase().valid("DRAFT", "PUBLISHED"),
}).required();

module.exports = {
  validateTemplateBody: runValidation(templateBody, "body"),
  validateTemplateListQuery: runValidation(templateListQuery, "query"),
  validateTemplateParams: runValidation(
    Joi.object({ templateId: objectId.required() }).required(),
    "params",
    "Invalid standard schedule template identifier."
  ),
};
