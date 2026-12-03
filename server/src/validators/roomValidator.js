const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");

const calendarDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value : helpers.error("any.invalid");
}).messages({ "any.invalid": "Enter a real calendar date in YYYY-MM-DD format." });
const filters = {
  building: Joi.string().uppercase().pattern(/^[A-Z]$/),
  section: Joi.number().integer().min(0).max(999),
  floor: Joi.number().integer().min(0).max(9),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(24),
};
const availability = Joi.object({
  ...filters,
  date: calendarDate.required(),
  firstSlot: Joi.number().integer().min(1).max(SLOT_TIME_PAIRS.length).required(),
  lastSlot: Joi.number().integer().min(Joi.ref("firstSlot")).max(SLOT_TIME_PAIRS.length).required(),
});
module.exports = {
  validateAvailability: runValidation(availability, "query"),
  validateRoomList: runValidation(Joi.object(filters), "query"),
  validateRoomParams: runValidation(Joi.object({ id: objectId.required() }), "params"),
  validateRoomUpdate: runValidation(Joi.object({
    isActive: Joi.boolean().strict(), isVisibleToStudents: Joi.boolean().strict(),
  }).min(1), "body"),
  validateRoomImport: runValidation(Joi.object({}).required(), "body"),
};
