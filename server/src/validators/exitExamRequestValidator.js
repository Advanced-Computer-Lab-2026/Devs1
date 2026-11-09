const Joi = require("joi");
const { runValidation } = require("./commonValidator");

// Requirement 115: ownership is server-resolved; only bounded paging is accepted.
const validateMyExitExamRequestsQuery = runValidation(Joi.object({
  page: Joi.number().integer().min(1).max(1000000).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
}).required(), "query");

module.exports = { validateMyExitExamRequestsQuery };
