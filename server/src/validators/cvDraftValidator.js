const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

const entry = Joi.object({
  title: Joi.string().trim().max(160).allow("").default(""),
  organization: Joi.string().trim().max(160).allow("").default(""),
  location: Joi.string().trim().max(160).allow("").default(""),
  startDate: Joi.string().trim().max(40).allow("").default(""),
  endDate: Joi.string().trim().max(40).allow("").default(""),
  description: Joi.string().trim().max(3000).allow("").default(""),
});

const projectEntry = entry.keys({
  toolsUsed: Joi.string().trim().max(500).allow("").default(""),
  skills: Joi.string().trim().max(1000).allow("").default(""),
});

const body = Joi.object({
  title: Joi.string().trim().min(1).max(100).required(),
  contact: Joi.object({
    fullName: Joi.string().trim().max(160).allow("").default(""),
    email: Joi.string().trim().email().max(254).allow("").default(""),
    phone: Joi.string().trim().max(40).allow("").default(""),
    location: Joi.string().trim().max(160).allow("").default(""),
    website: Joi.string().trim().max(300).allow("").default(""),
    linkedIn: Joi.string().trim().max(300).allow("").default(""),
  }).required(),
  summary: Joi.string().trim().max(3000).allow("").default(""),
  education: Joi.array().items(entry).max(30).default([]),
  experience: Joi.array().items(entry).max(30).default([]),
  projects: Joi.array().items(projectEntry).max(30).default([]),
  skills: Joi.array().items(Joi.string().trim().max(100).allow("")).max(100).default([]),
  certifications: Joi.array().items(entry).max(30).default([]),
  languages: Joi.array().items(Joi.string().trim().max(100).allow("")).max(50).default([]),
  activities: Joi.array().items(entry).max(30).default([]),
}).required();

module.exports = {
  validateCvDraftParams: runValidation(Joi.object({ draftId: objectId.required() }).required(), "params"),
  validateCvDraftBody: runValidation(body, "body", "Please check the CV fields and try again."),
  validateEmptyBody: runValidation(Joi.object({}).required(), "body"),
};
