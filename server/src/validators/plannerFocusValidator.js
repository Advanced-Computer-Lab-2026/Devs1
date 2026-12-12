const Joi = require("joi");
const { DateTime } = require("luxon");
const { runValidation, objectId } = require("./commonValidator");
module.exports = {
  taskHistory: runValidation(Joi.object({ page: Joi.number().integer().min(1).max(100000).default(1) }).required(), "query"),
  history: runValidation(Joi.object({ date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => DateTime.fromISO(value, { zone: "Africa/Cairo" }).isValid ? value : helpers.error("any.invalid")), page: Joi.number().integer().min(1).max(100000).default(1) }).required(), "query"),
  tasks: runValidation(Joi.object({ date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => DateTime.fromISO(value, { zone: "Africa/Cairo" }).isValid ? value : helpers.error("any.invalid")), page: Joi.number().integer().min(1).max(100000).default(1) }).required(), "query"),
  start: runValidation(Joi.object({ taskId: objectId.required(), workMinutes: Joi.number().integer().min(15).max(1440).multiple(5), breakMinutes: Joi.number().integer().min(0).max(1440).multiple(5), totalBreakMinutes: Joi.number().integer().min(0).max(1435).multiple(5), breakCount: Joi.number().integer().min(0).max(143), requestId: Joi.string().guid({ version: "uuidv4" }).required() }).and("totalBreakMinutes", "breakCount").without("totalBreakMinutes", ["workMinutes", "breakMinutes"]).required(), "body"),
  action: runValidation(Joi.object({ action: Joi.string().valid("pause", "resume", "end", "review").required(), revision: Joi.number().integer().min(0).required(), outcome: Joi.when("action", { is: "review", then: Joi.string().valid("COMPLETE", "LATER", "SCHEDULE").required(), otherwise: Joi.forbidden() }) }).required(), "body"),
};
