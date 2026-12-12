const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");
const { EVENT_CATEGORIES } = require("../models/StudentEvent");
const { isValidIsoDate } = require("../services/calendarEvents");

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const isoDate = Joi.string()
  .trim()
  .custom((value, helpers) => (isValidIsoDate(value) ? value : helpers.error("any.invalid")))
  .messages({ "any.invalid": "Enter a valid calendar date in YYYY-MM-DD format." });

const clockTime = Joi.string()
  .trim()
  .pattern(TIME_PATTERN)
  .messages({ "string.pattern.base": "Times must use HH:mm format." });

const eventPayloadSchema = Joi.object({
  title: Joi.string().trim().min(1).max(150).required().messages({
    "string.empty": "Event name is required.",
    "any.required": "Event name is required.",
    "string.max": "Event name must be 150 characters or fewer.",
  }),
  category: Joi.string()
    .trim()
    .uppercase()
    .valid(...EVENT_CATEGORIES)
    .default("GENERAL"),
  description: Joi.string().trim().max(2000).allow("", null).default(""),
  location: Joi.string().trim().max(200).allow("", null).default(""),
  isAllDay: Joi.boolean().default(false),
  startDate: isoDate.required().messages({
    "any.required": "Start date is required.",
  }),
  startTime: Joi.alternatives()
    .try(clockTime, Joi.valid("", null))
    .default(""),
  endDate: Joi.alternatives()
    .try(isoDate, Joi.valid("", null))
    .default(""),
  endTime: Joi.alternatives()
    .try(clockTime, Joi.valid("", null))
    .default(""),
  courseId: Joi.alternatives()
    .try(objectId, Joi.valid("", null))
    .default(null),
  reminderMinutes: Joi.number()
    .integer()
    .min(0)
    .max(40320)
    .allow(null)
    .default(null),
})
  .custom((value, helpers) => {
    const startDate = value.startDate;
    const endDate = value.endDate || "";
    const startTime = value.startTime || "";
    const endTime = value.endTime || "";

    if (value.isAllDay) {
      if (startTime || endTime) {
        return helpers.message("All-day events cannot specify clock times.");
      }
      if (endDate && endDate < startDate) {
        return helpers.message("End date must be on or after the start date.");
      }
      return { ...value, startTime: "", endTime: "", endDate };
    }

    if (!startTime) {
      return helpers.message("Start time is required for timed events.");
    }

    if (endDate && !endTime) {
      return helpers.message("Specify an end time when setting a separate end date.");
    }

    if (endTime) {
      const effectiveEndDate = endDate || startDate;
      const startKey = `${startDate}T${startTime}`;
      const endKey = `${effectiveEndDate}T${endTime}`;
      if (endKey <= startKey) {
        return helpers.message("End date and time must be after the start date and time.");
      }
      return { ...value, startTime, endTime, endDate: effectiveEndDate };
    }

    return { ...value, startTime, endTime: "", endDate: "" };
  })
  .required();

const listEventsQuerySchema = Joi.object({
  category: Joi.string().trim().uppercase().valid("ALL", ...EVENT_CATEGORIES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  upcoming: Joi.boolean().optional(),
}).required();

module.exports = {
  validateEventParams: runValidation(
    Joi.object({ eventId: objectId.required() }).required(),
    "params",
    "Invalid event identifier."
  ),
  validateListEventsQuery: runValidation(listEventsQuerySchema, "query"),
  validateCreateEventBody: runValidation(eventPayloadSchema, "body"),
  validateUpdateEventBody: runValidation(eventPayloadSchema, "body"),
};
