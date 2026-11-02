const Joi = require("joi");
const FinancialRecord = require("../models/FinancialRecord");
const { objectId, runValidation } = require("./commonValidator");

const calendarDate = () => Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1 || date.toISOString().slice(0, 10) !== value
    ? helpers.error("any.invalid") : value;
});

const filterSchema = () => ({
  search: Joi.string().trim().min(1).max(160),
  dateFrom: calendarDate(),
  dateTo: calendarDate(),
  settlementOption: Joi.string().valid(...FinancialRecord.schema.path("settlementOption").enumValues),
  status: Joi.string().valid(...FinancialRecord.schema.path("status").enumValues),
});

const rangeRule = (value, helpers) => value.dateFrom && value.dateTo && value.dateFrom > value.dateTo
  ? helpers.message("The start date must not be after the end date.") : value;

module.exports = {
  validateFinancialAdjustmentBody: runValidation(Joi.object({ reason: Joi.string().trim().min(1).max(2000).required() }).required(), "body"),
  validateFinancialRecordQuery: runValidation(Joi.object({
    ...filterSchema(),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    pageSize: Joi.number().integer().min(1).max(100).default(20),
  }).custom(rangeRule).required(), "query"),
  validateFinancialRecordExportQuery: runValidation(Joi.object(filterSchema()).custom(rangeRule).required(), "query"),
  validateFinancialRecordParams: runValidation(Joi.object({ recordId: objectId.required() }).required(), "params"),
};
