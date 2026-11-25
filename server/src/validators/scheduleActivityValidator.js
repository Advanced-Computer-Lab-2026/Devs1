const Joi = require("joi");
const { runValidation } = require("./commonValidator");

const calendarDate = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .custom((value, helpers) => {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ||
      date.getUTCFullYear() < 1 ||
      date.toISOString().slice(0, 10) !== value
      ? helpers.error("any.invalid")
      : value;
  })
  .messages({
    "string.pattern.base": "Dates must be in YYYY-MM-DD format.",
    "any.invalid": "Invalid calendar date.",
  });

const querySchema = Joi.object({
  search: Joi.string().trim().max(160).pattern(/^[^\u0000]*$/).allow(""),
  action: Joi.string()
    .trim()
    .uppercase()
    .valid("PROCESSED", "REOPENED", "")
    .allow(""),
  from: calendarDate.allow(""),
  to: calendarDate.allow(""),
  studentId: Joi.string().trim().max(50).allow(""),
})
  .custom((value, helpers) => {
    if (value.from && value.to && value.from > value.to) {
      return helpers.message("The start date must not be after the end date.");
    }
    return value;
  })
  .unknown(false);

const validateScheduleActivityQuery = runValidation(
  querySchema,
  "query",
  "Invalid schedule activity query parameters."
);

module.exports = {
  validateScheduleActivityQuery,
};

