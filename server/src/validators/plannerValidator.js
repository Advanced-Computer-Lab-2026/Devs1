const Joi = require("joi");
const { DateTime } = require("luxon");
const { runValidation, objectId } = require("./commonValidator");
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => DateTime.fromISO(value).isValid ? value : helpers.error("any.invalid"));
const start = Joi.string().max(50).pattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/).custom((value, helpers) => DateTime.fromISO(value, { setZone: true }).isValid ? value : helpers.error("any.invalid"));
const completionTime = start.custom((value, helpers) => DateTime.fromISO(value).toMillis() <= DateTime.now().toMillis() ? value : helpers.message({ "custom": "Completion time cannot be in the future." }));
const fields = {
  title: Joi.string().trim().min(1).max(160), description: Joi.string().trim().allow("").max(4000),
  dueDate: date.allow(null), category: objectId.allow(null),
  durationMinutes: Joi.number().integer().min(15).max(1440).multiple(15).allow(null),
  scheduledDate: date.allow(null), scheduledTime: Joi.string().pattern(/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/).allow(null),
  scheduledStart: start.allow(null), completed: Joi.boolean().strict(),
};
const revision = Joi.number().integer().min(0).required();
const validate = (schema, source) => runValidation(Joi.object(schema).required(), source);
const taskListSchema = Joi.object({
    bucket: Joi.string().valid("pending", "todo", "done").default("pending"),
    search: Joi.string().trim().allow("").max(160).default(""), category: objectId.allow("none", "").default(""),
    categories: Joi.array().items(objectId.allow("none")).single().unique().max(200),
    page: Joi.number().integer().min(1).max(100000).default(1),
    dateFilter: Joi.string().valid("all", "none", "today", "tomorrow", "week", "custom").default("all"),
    dateFrom: Joi.when("dateFilter", { is: "custom", then: date.required(), otherwise: Joi.forbidden() }),
    dateTo: Joi.when("dateFilter", { is: "custom", then: date.required(), otherwise: Joi.forbidden() }),
    completionFilter: Joi.string().valid("all", "none", "today", "yesterday", "week", "custom").default("all"),
    completionFrom: Joi.when("completionFilter", { is: "custom", then: date.required(), otherwise: Joi.forbidden() }),
    completionTo: Joi.when("completionFilter", { is: "custom", then: date.required(), otherwise: Joi.forbidden() }),
    dueFilter: Joi.string().valid("all", "overdue", "today", "week", "none").default("all"),
    durationFilter: Joi.string().valid("all", "none", "short", "medium", "long").default("all"),
    sort: Joi.string().valid("date", "dueDate", "duration", "newest").default("dueDate"),
  }).custom((value, helpers) => (value.category && value.categories?.length) || (value.dateFilter === "custom" && value.dateFrom > value.dateTo) || (value.completionFilter === "custom" && value.completionFrom > value.completionTo) ? helpers.error("any.invalid") : value).required();
module.exports = {
  id: validate({ id: objectId.required() }, "params"),
  empty: validate({}, "query"),
  taskCreate: validate({ ...fields, title: fields.title.required(), completedAt: Joi.when("completed", { is: true, then: completionTime, otherwise: Joi.forbidden() }), requestId: Joi.string().guid({ version: "uuidv4" }).required() }, "body"),
  taskUpdate: runValidation(Joi.object({ ...fields, completedAt: completionTime, revision }).or(...Object.keys(fields), "completedAt").required(), "body"),
  remove: validate({ revision }, "body"),
  categoryCreate: validate({ name: Joi.string().trim().min(1).max(60).required(), color: Joi.string().pattern(/^#[a-f\d]{6}$/i).required() }, "body"),
  categoryUpdate: validate({ name: Joi.string().trim().min(1).max(60).required(), color: Joi.string().pattern(/^#[a-f\d]{6}$/i).required(), revision }, "body"),
  list: runValidation(taskListSchema, "query"),
  taskListSchema,
  events: runValidation(Joi.object({ start: start.required(), end: start.required() }).custom((value, helpers) => {
    const length = Date.parse(value.end) - Date.parse(value.start);
    return length > 0 && length <= 63 * 86400000 ? value : helpers.error("any.invalid");
  }).required(), "query"),
};
