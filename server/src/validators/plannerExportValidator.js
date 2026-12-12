const Joi = require("joi");
const { DateTime } = require("luxon");
const { runValidation } = require("./commonValidator");
const { taskListSchema } = require("./plannerValidator");
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => DateTime.fromISO(value).isValid ? value : helpers.error("any.invalid")).required();
const filters = taskListSchema.fork(["bucket", "page", "sort"], schema => schema.forbidden());
module.exports = {
  plan: runValidation(Joi.object({ date, view: Joi.string().valid("daily", "weekly").required(), filters: filters.optional() }).required(), "body"),
  focus: runValidation(Joi.object({ date }).required(), "body"),
};
