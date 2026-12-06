const Joi = require("joi");
const { runValidation } = require("./commonValidator");

// The forecast always targets the next term (decision 1), so it takes no parameters.
const validateForecastQuery = runValidation(Joi.object({}).required(), "query");

module.exports = { validateForecastQuery };
