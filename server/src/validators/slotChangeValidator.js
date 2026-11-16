const Joi = require("joi");

const identifierSchema = Joi.string()
  .pattern(/^[0-9a-fA-F]{24}$/)
  .messages({
    "string.pattern.base": "Must be a valid 24 character identifier.",
  });

const slotSnapshotSchema = Joi.object({
  courseOffering: identifierSchema.required(),
  groupNumber: Joi.number().integer().min(1).required(),
  day: Joi.string().trim().uppercase().required(),
  startTime: Joi.string().trim().required(),
  endTime: Joi.string().trim().required(),
  room: Joi.string().trim().required(),
});

const schemas = {
  createRequestBody: Joi.object({
    course: identifierSchema,
    courseId: identifierSchema,
    componentType: Joi.string().valid("LECTURE", "TUTORIAL", "LAB").required(),
    currentSlot: slotSnapshotSchema.required(),
    preferenceNote: Joi.string().trim().max(500).allow(""),
  }).or("course", "courseId").required(),
  decideRequestBody: Joi.object({
    decision: Joi.string().valid("APPROVED", "REJECTED").required(),
    // The server reads the group's day, time and room from the offering; if a
    // client sends them, all four must be present and are checked.
    replacementSlot: Joi.when("decision", {
      is: "APPROVED",
      then: Joi.object({
        courseOffering: identifierSchema.required(),
        groupNumber: Joi.number().integer().min(1).required(),
        day: Joi.string().trim().uppercase(),
        startTime: Joi.string().trim(),
        endTime: Joi.string().trim(),
        room: Joi.string().trim(),
      }).and("day", "startTime", "endTime", "room").required(),
      otherwise: Joi.forbidden(),
    }),
    responseNote: Joi.string().trim().max(500).allow(""),
  }).required(),
  listSlotChangesQuery: Joi.object({

    search: Joi.string().trim().max(100).allow(""),
    q: Joi.string().trim().max(100).allow(""),
    status: Joi.string()
      .trim()
      .uppercase()
      .valid("PENDING", "APPROVED", "REJECTED", "WITHDRAWN", ""),
    course: Joi.string().trim().max(100).allow(""),
    advisor: identifierSchema.allow(""),
    submissionDate: Joi.date().iso().allow(null, ""),
    submittedFrom: Joi.date().iso().allow(null, ""),
    submittedTo: Joi.date().iso().allow(null, "").when("submittedFrom", {
      is: Joi.date().iso().required(),
      then: Joi.date().iso().min(Joi.ref("submittedFrom")).messages({
        "date.min": "submittedTo must be greater than or equal to submittedFrom.",
      }),
    }),
  }).unknown(true),
  requestIdParams: Joi.object({
    requestId: identifierSchema.required(),
  }).required(),
  createSlotChangeBody: Joi.object({
    course: identifierSchema,
    courseId: identifierSchema,
    componentType: Joi.string()
      .uppercase()
      .valid("LECTURE", "TUTORIAL", "LAB")
      .required(),
    currentSlot: Joi.object({
      courseOffering: identifierSchema.required(),
      groupNumber: Joi.number().integer().min(1).required(),
      day: Joi.string().required(),
      startTime: Joi.string().required(),
      endTime: Joi.string().required(),
      room: Joi.string().required(),
    }).required(),
    preferenceNote: Joi.string().trim().max(1000).allow("").optional(),
  }).or("course", "courseId").required(),
  decideSlotChangeBody: Joi.object({
    status: Joi.string().uppercase().valid("APPROVED", "REJECTED").required(),
    responseNote: Joi.string().trim().max(1000).allow("").optional(),
    approvedReplacementSlot: Joi.when("status", {
      is: "APPROVED",
      then: Joi.object({
        courseOffering: identifierSchema.required(),
        groupNumber: Joi.number().integer().min(1).required(),
        day: Joi.string().trim().uppercase(),
        startTime: Joi.string().trim(),
        endTime: Joi.string().trim(),
        room: Joi.string().trim(),
      }).and("day", "startTime", "endTime", "room").required(),
      otherwise: Joi.forbidden(),
    }),
  }).required(),
};

const runValidation = (schema, source) => (req, res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    allowUnknown: source === "query",
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: "Invalid request parameters.",
      errors: error.details.map(({ message, path }) => ({
        field: path.join("."),
        message,
      })),
    });
  }

  req.validated = { ...(req.validated || {}), [source]: value };
  next();
};

const validateListSlotChangesQuery = runValidation(
  schemas.listSlotChangesQuery,
  "query"
);

const validateSlotChangeRequestIdParams = runValidation(
  schemas.requestIdParams,
  "params"
);

const validateCreateSlotChangeBody = runValidation(
  schemas.createSlotChangeBody,
  "body"
);

const validateDecideSlotChangeBody = runValidation(
  schemas.decideSlotChangeBody,
  "body"
);

const validateSlotChangeCreateBody = runValidation(
  schemas.createRequestBody,
  "body"
);

const validateSlotChangeDecideBody = runValidation(
  schemas.decideRequestBody,
  "body"
);

module.exports = {
  validateSlotChangeRequestIdParams,
  validateListSlotChangesQuery,
  validateCreateSlotChangeBody,
  validateDecideSlotChangeBody,
  validateSlotChangeCreateBody,
  validateSlotChangeDecideBody,
};

