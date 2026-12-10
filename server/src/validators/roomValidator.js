const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");
const { ROOM_TYPES, WEEKDAYS } = require("../constants/roomReservationConstants");

const calendarDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value : helpers.error("any.invalid");
}).messages({ "any.invalid": "Enter a real calendar date in YYYY-MM-DD format." });

const filters = {
  search: Joi.string().trim().max(100).allow(""),
  building: Joi.string().uppercase().pattern(/^[A-Z]$/),
  section: Joi.number().integer().min(0).max(999),
  floor: Joi.number().integer().min(0).max(9),
  roomType: Joi.string().valid(...ROOM_TYPES),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(24),
};

const availability = Joi.object({
  ...filters,
  attendeeCount: Joi.number().integer().min(1).max(2000),
  date: calendarDate.required(),
  firstSlot: Joi.number().integer().min(1).max(SLOT_TIME_PAIRS.length).required(),
  lastSlot: Joi.number().integer().min(Joi.ref("firstSlot")).max(SLOT_TIME_PAIRS.length).required(),
});

const roomList = Joi.object({
  ...filters,
  isBookable: Joi.boolean(),
});

const roomUpdate = Joi.object({
  isActive: Joi.boolean().strict(),
  isVisibleToStudents: Joi.boolean().strict(),
  isBookable: Joi.boolean().strict(),
  roomType: Joi.string().valid(...ROOM_TYPES),
  capacity: Joi.number().integer().min(1).max(2000).strict().allow(null),
  allowedDays: Joi.array().items(Joi.string().valid(...WEEKDAYS)).unique(),
  allowedSlots: Joi.array().items(Joi.number().integer().min(1).max(SLOT_TIME_PAIRS.length).strict()).unique(),
}).min(1);

module.exports = {
  calendarDate,
  validateAvailability: runValidation(availability, "query"),
  validateRoomList: runValidation(roomList, "query"),
  validateRoomParams: runValidation(Joi.object({ id: objectId.required() }), "params"),
  validateRoomUpdate: runValidation(roomUpdate, "body"),
  validateRoomImport: runValidation(Joi.object({}).required(), "body"),
};
