const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

const academicTermSchema = Joi.object({
  academicYear: Joi.string().trim().pattern(/^\d{4}\/\d{4}$/).required().messages({
    "string.empty": "Academic year is required.",
    "string.pattern.base": "Academic year must use the YYYY/YYYY format.",
    "any.required": "Academic year is required.",
  }),
  season: Joi.string()
    .valid("WINTER", "SPRING", "SUMMER")
    .required()
    .messages({
      "any.only": "Season must be one of WINTER, SPRING, or SUMMER.",
      "any.required": "Season is required.",
    }),
  termStartDate: Joi.date().iso().required().messages({
    "date.base": "Term start date must be a valid date.",
    "any.required": "Term start date is required.",
  }),
  termEndDate: Joi.date()
    .iso()
    .greater(Joi.ref("termStartDate"))
    .required()
    .messages({
      "date.greater": "Term end date must be after the term start date.",
      "date.base": "Term end date must be a valid date.",
      "any.required": "Term end date is required.",
    }),
  teachingStartDate: Joi.date().iso().required().messages({
    "date.base": "Teaching start date must be a valid date.",
    "any.required": "Teaching start date is required.",
  }),
  teachingEndDate: Joi.date()
    .iso()
    .greater(Joi.ref("teachingStartDate"))
    .required()
    .messages({
      "date.greater": "Teaching end date must be after teaching start date.",
      "date.base": "Teaching end date must be a valid date.",
      "any.required": "Teaching end date is required.",
    }),
  registrationStartDate: Joi.date().iso().required().messages({
    "date.base": "Registration start date must be a valid date.",
    "any.required": "Registration start date is required.",
  }),
  registrationEndDate: Joi.date()
    .iso()
    .greater(Joi.ref("registrationStartDate"))
    .required()
    .messages({
      "date.greater": "Registration end date must be after registration start date.",
      "date.base": "Registration end date must be a valid date.",
      "any.required": "Registration end date is required.",
    }),
  advisingStartDate: Joi.date().iso().allow(null).optional().messages({
    "date.base": "Advising start date must be a valid date.",
  }),
  advisingDeadline: Joi.date().iso().required().messages({
    "date.base": "Advising deadline must be a valid date.",
    "any.required": "Advising deadline is required.",
  }),
  wholeScheduleSwapDeadline: Joi.date().iso().required().messages({
    "date.base": "Whole schedule swap deadline must be a valid date.",
    "any.required": "Whole schedule swap deadline is required.",
  }),
}).custom((values, helpers) => {
  if (values.teachingStartDate && values.termStartDate) {
    if (new Date(values.teachingStartDate) < new Date(values.termStartDate)) {
      return helpers.message("Teaching start date cannot be before term start date.");
    }
  }
  if (values.teachingEndDate && values.termEndDate) {
    if (new Date(values.teachingEndDate) > new Date(values.termEndDate)) {
      return helpers.message("Teaching end date cannot be after term end date.");
    }
  }
  if (values.advisingStartDate && values.advisingDeadline) {
    if (new Date(values.advisingStartDate) >= new Date(values.advisingDeadline)) {
      return helpers.message("Advising deadline must be after advising start date.");
    }
  }
  return values;
});

const updateAcademicTermSchema = Joi.object({
  academicYear: Joi.string().trim().pattern(/^\d{4}\/\d{4}$/),
  season: Joi.string().valid("WINTER", "SPRING", "SUMMER"),
  termStartDate: Joi.date().iso(),
  termEndDate: Joi.date().iso(),
  teachingStartDate: Joi.date().iso(),
  teachingEndDate: Joi.date().iso(),
  registrationStartDate: Joi.date().iso(),
  registrationEndDate: Joi.date().iso(),
  advisingStartDate: Joi.date().iso().allow(null),
  advisingDeadline: Joi.date().iso(),
  wholeScheduleSwapDeadline: Joi.date().iso(),
})
  .min(1)
  .custom((values, helpers) => {
    if (values.termStartDate && values.termEndDate) {
      if (new Date(values.termStartDate) >= new Date(values.termEndDate)) {
        return helpers.message("Term end date must be after term start date.");
      }
    }
    if (values.teachingStartDate && values.teachingEndDate) {
      if (new Date(values.teachingStartDate) >= new Date(values.teachingEndDate)) {
        return helpers.message("Teaching end date must be after teaching start date.");
      }
    }
    if (values.teachingStartDate && values.termStartDate) {
      if (new Date(values.teachingStartDate) < new Date(values.termStartDate)) {
        return helpers.message("Teaching start date cannot be before term start date.");
      }
    }
    if (values.teachingEndDate && values.termEndDate) {
      if (new Date(values.teachingEndDate) > new Date(values.termEndDate)) {
        return helpers.message("Teaching end date cannot be after term end date.");
      }
    }
    if (values.registrationStartDate && values.registrationEndDate) {
      if (new Date(values.registrationStartDate) >= new Date(values.registrationEndDate)) {
        return helpers.message("Registration end date must be after registration start date.");
      }
    }
    if (values.advisingStartDate && values.advisingDeadline) {
      if (new Date(values.advisingStartDate) >= new Date(values.advisingDeadline)) {
        return helpers.message("Advising deadline must be after advising start date.");
      }
    }
    return values;
  });

const validate = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.body, {
    abortEarly: false,
    allowUnknown: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: "Invalid request payload.",
      errors: error.details.map(({ message, path }) => ({
        field: path.join("."),
        message,
      })),
    });
  }

  req.body = value;
  next();
};

const validateCreateAcademicTerm = validate(academicTermSchema);
const validateUpdateAcademicTerm = validate(updateAcademicTermSchema);
const validateAcademicTermParams = runValidation(
  Joi.object({ id: objectId.required() }).required(),
  "params",
  "Invalid academic term identifier."
);

module.exports = {
  validateCreateAcademicTerm,
  validateUpdateAcademicTerm,
  validateAcademicTermParams,
};
