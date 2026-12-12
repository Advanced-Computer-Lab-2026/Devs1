const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

const optionalText = (max) => Joi.string().trim().max(max).allow("").default("");
const optionalUrl = () => Joi.string().trim().max(300).allow("").uri({ scheme: ["http", "https"] }).default("");
const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const validateDateRange = (value, helpers) => {
  const { startDate, endDate } = value;
  if (isIsoDate(startDate) && isIsoDate(endDate) && endDate < startDate) return helpers.error("object.dateOrder");
  return value;
};

const entry = Joi.object({
  title: optionalText(160),
  organization: optionalText(160),
  location: optionalText(160),
  startDate: optionalText(40),
  endDate: optionalText(40),
  description: optionalText(3000),
}).custom(validateDateRange).messages({ "object.dateOrder": "End date must be on or after start date." });

const projectEntry = entry.keys({
  toolsUsed: optionalText(500),
  skills: optionalText(1000),
});

const body = Joi.object({
  title: Joi.string().trim().empty("").max(100).default("Untitled CV"),
  contact: Joi.object({
    fullName: optionalText(160),
    email: optionalText(254).email(),
    phone: optionalText(40),
    location: optionalText(160),
    website: optionalUrl(),
    linkedIn: optionalUrl(),
    github: optionalUrl(),
  }).required(),
  summary: optionalText(3000),
  education: Joi.array().items(entry).max(30).optional().default([]),
  experience: Joi.array().items(entry).max(30).optional().default([]),
  projects: Joi.array().items(projectEntry).max(30).optional().default([]),
  skills: Joi.array().items(optionalText(100)).max(100).default([]),
  certifications: Joi.array().items(entry).max(30).optional().default([]),
  languages: Joi.array().items(optionalText(100)).max(50).default([]),
  activities: Joi.array().items(entry).max(30).optional().default([]),
}).required();

module.exports = {
  validateCvDraftParams: runValidation(Joi.object({ draftId: objectId.required() }).required(), "params"),
  validateCvDraftBody: runValidation(body, "body", "Please check the CV fields and try again."),
  validateEmptyBody: runValidation(Joi.object({}).required(), "body"),
};
