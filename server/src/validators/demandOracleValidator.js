const Joi = require("joi");
const { runValidation } = require("./commonValidator");

// The forecast always targets the next term (decision 1) and the backtest covers every
// past term, so neither takes parameters.
const validateForecastQuery = runValidation(Joi.object({}).required(), "query");
const validateBacktestQuery = validateForecastQuery;

// Caution level (decision 7): Average, Safe (75%) or Very safe (90%, the default).
const validateRecommendationQuery = runValidation(
  Joi.object({
    level: Joi.string().valid("mean", "p75", "p90").default("p90").messages({
      "any.only": "Level must be mean, p75 or p90.",
    }),
  }).required(),
  "query"
);

module.exports = { validateForecastQuery, validateBacktestQuery, validateRecommendationQuery };
