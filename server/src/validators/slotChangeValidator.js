const Joi = require("joi");

const identifierSchema = Joi.string()
  .pattern(/^[0-9a-fA-F]{24}$/)
  .messages({
    "string.pattern.base": "Must be a valid 24 character identifier.",
  });

const schemas = {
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
};

const runValidation = (schema, source) => (req, res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    allowUnknown: true,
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

module.exports = {
  validateSlotChangeRequestIdParams,
  validateListSlotChangesQuery,
};

