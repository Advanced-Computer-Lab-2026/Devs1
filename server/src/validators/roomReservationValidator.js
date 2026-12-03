const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");
const { calendarDate } = require("./roomValidator");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");
const { RESERVATION_STATUSES } = require("../constants/roomReservationConstants");

const maxSlot = SLOT_TIME_PAIRS.length;

const createReservation = Joi.object({
  roomId: objectId.required(),
  date: calendarDate.required(),
  firstSlot: Joi.number().integer().min(1).max(maxSlot).strict().required(),
  lastSlot: Joi.number().integer().min(Joi.ref("firstSlot")).max(maxSlot).strict().required(),
  attendeeCount: Joi.number().integer().min(1).max(2000).strict().required(),
  purpose: Joi.string().trim().min(3).max(500).required(),
});

const myList = Joi.object({
  status: Joi.string().valid(...RESERVATION_STATUSES),
  date: calendarDate,
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(25),
});

const staffList = Joi.object({
  status: Joi.string().valid(...RESERVATION_STATUSES),
  date: calendarDate,
  roomId: objectId,
  building: Joi.string().uppercase().pattern(/^[A-Z]$/),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(25),
});

const approveBody = Joi.object({
  decisionNote: Joi.string().trim().max(500).allow("").default(""),
});

const rejectBody = Joi.object({
  decisionNote: Joi.string().trim().min(3).max(500).required().messages({
    "any.required": "A rejection reason is required.",
    "string.empty": "A rejection reason is required.",
    "string.min": "Enter a rejection reason of at least 3 characters.",
  }),
});

const cancelBody = Joi.object({
  reason: Joi.string().trim().max(500).allow("").default(""),
});

module.exports = {
  validateCreateReservation: runValidation(createReservation, "body"),
  validateMyReservations: runValidation(myList, "query"),
  validateStaffReservations: runValidation(staffList, "query"),
  validateReservationParams: runValidation(Joi.object({ id: objectId.required() }), "params"),
  validateApproveReservation: runValidation(approveBody, "body"),
  validateRejectReservation: runValidation(rejectBody, "body"),
  validateCancelReservation: runValidation(cancelBody, "body"),
};
