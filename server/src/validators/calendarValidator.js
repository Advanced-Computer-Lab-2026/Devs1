const Joi = require("joi");
const { runValidation } = require("./commonValidator");

const validateCalendarQuery = runValidation(Joi.object({}).required(), "query");
const validateCalendarBody = runValidation(Joi.object({}).default({}), "body");
const validateCalendarCallback = runValidation(Joi.object({
  state: Joi.string().pattern(/^[a-f0-9]{64}$/).required(),
  code: Joi.string().min(1).max(4096),
  error: Joi.string().min(1).max(200),
  scope: Joi.string().max(2000), authuser: Joi.string().max(100), prompt: Joi.string().max(100),
  hd: Joi.string().max(253), iss: Joi.string().uri().max(300),
}).xor("code", "error").required(), "query");

module.exports = { validateCalendarQuery, validateCalendarBody, validateCalendarCallback };
