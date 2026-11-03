const Joi = require("joi");
const { runValidation } = require("./commonValidator");

// Requirement 114: identity and acceptance status are always server-owned.
const validateMyGraduationPlansQuery = runValidation(Joi.object({
  page: Joi.number().integer().min(1).max(1000000).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
}).required(), "query");

module.exports = { validateMyGraduationPlansQuery };
