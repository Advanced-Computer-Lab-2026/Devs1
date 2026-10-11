const Joi = require("joi");

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
const ACADEMIC_YEAR_PATTERN = /^\d{4}\/\d{4}$/;

const objectId = Joi.string().pattern(OBJECT_ID_PATTERN).messages({
  "string.pattern.base": "Must be a valid 24 character identifier.",
});

const studentId = Joi.string().pattern(STUDENT_ID_PATTERN).messages({
  "string.pattern.base": "Student IDs use the XX-XXXXX format, for example 64-12345.",
});

const academicYear = Joi.string().pattern(ACADEMIC_YEAR_PATTERN).messages({
  "string.pattern.base": "Academic years use the YYYY/YYYY format, for example 2024/2025.",
});

const runValidation = (schema, source, message = "Invalid request.") => (req, res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    allowUnknown: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message,
      errors: error.details.map(({ message: detailMessage, path }) => ({
        field: path.join("."),
        message: detailMessage,
      })),
    });
  }

  req[source] = value;
  req.validated = { ...(req.validated || {}), [source]: value };
  next();
};

module.exports = {
  objectId,
  studentId,
  academicYear,
  runValidation,
};
