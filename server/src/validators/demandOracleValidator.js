const Joi = require("joi");
const { runValidation } = require("./commonValidator");

// The forecast always targets the next term (decision 1) and the backtest covers every
// past term, so neither takes parameters.
const validateForecastQuery = runValidation(Joi.object({}).required(), "query");
const validateBacktestQuery = validateForecastQuery;

module.exports = { validateForecastQuery, validateBacktestQuery };
