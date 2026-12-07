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

// What-if (step 5): at least one change; pass rates move by -30..+30 points; group sizes
// are whole seats from 1 to 500. Unknown parameters are refused.
const groupSize = (label) => Joi.number().integer().min(1).max(500).messages({
  "number.base": `${label} must be a whole number of seats.`,
  "number.integer": `${label} must be a whole number of seats.`,
  "number.min": `${label} must be between 1 and 500 seats.`,
  "number.max": `${label} must be between 1 and 500 seats.`,
});
const validateWhatIfQuery = runValidation(
  Joi.object({
    level: Joi.string().valid("mean", "p75", "p90").default("p90").messages({
      "any.only": "Level must be mean, p75 or p90.",
    }),
    passRateChange: Joi.number().integer().min(-30).max(30).default(0).messages({
      "number.base": "Pass rate change must be a whole number of percentage points.",
      "number.integer": "Pass rate change must be a whole number of percentage points.",
      "number.min": "Pass rate change must be between -30 and +30 points.",
      "number.max": "Pass rate change must be between -30 and +30 points.",
    }),
    lectureSize: groupSize("Lecture group size"),
    tutorialSize: groupSize("Tutorial group size"),
    labSize: groupSize("Lab group size"),
  })
    .required()
    .custom((value, helpers) =>
      value.passRateChange || value.lectureSize || value.tutorialSize || value.labSize ? value : helpers.error("any.custom")
    )
    .messages({ "any.custom": "Choose at least one change: a pass rate change or a group size." }),
  "query"
);

module.exports = { validateForecastQuery, validateBacktestQuery, validateRecommendationQuery, validateWhatIfQuery };
