const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");
const { calendarDate } = require("./roomValidator");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");
const { CLOSURE_REASON_TYPES, CLOSURE_STATUSES } = require("../constants/roomReservationConstants");

const maxSlot = SLOT_TIME_PAIRS.length;

const createClosure = Joi.object({
  roomId: objectId.required(),
  date: calendarDate.required(),
  firstSlot: Joi.number().integer().min(1).max(maxSlot).strict().required(),
  lastSlot: Joi.number().integer().min(Joi.ref("firstSlot")).max(maxSlot).strict().required(),
  reasonType: Joi.string().valid(...CLOSURE_REASON_TYPES).required(),
  reason: Joi.string().trim().min(3).max(500).required(),
});

const listClosures = Joi.object({
  status: Joi.string().valid(...CLOSURE_STATUSES),
  date: calendarDate,
  roomId: objectId,
  building: Joi.string().uppercase().pattern(/^[A-Z]$/),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(25),
});

module.exports = {
  validateCreateClosure: runValidation(createClosure, "body"),
  validateListClosures: runValidation(listClosures, "query"),
  validateClosureParams: runValidation(Joi.object({ id: objectId.required() }), "params"),
  validateCancelClosure: runValidation(Joi.object({}).default({}), "body"),
};
