const Joi = require("joi");

const MAJORS = ["CS", "DMET"];
const SEASONS = ["WINTER", "SPRING", "SUMMER"];
const COURSE_TYPES = ["CORE", "ELECTIVE", "HUMA"];

const schemas = {
  listCoursesQuery: Joi.object({
    search: Joi.string().trim().min(1).max(80),
    major: Joi.string().trim().uppercase().valid(...MAJORS),
    semester: Joi.number().integer().min(1).max(10),
    courseType: Joi.string().trim().uppercase().valid(...COURSE_TYPES),
  }).required(),

  listTermsQuery: Joi.object({
    academicYear: Joi.string().trim().min(4).max(20),
    season: Joi.string().trim().uppercase().valid(...SEASONS),
  }).required(),
};


const runValidation = (schema, source) => (req, res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    allowUnknown: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: "Invalid request.",
      errors: error.details.map(({ message, path }) => ({
        field: path.join("."),
        message,
      })),
    });
  }

  req.validated = { ...(req.validated || {}), [source]: value };
  next();
};

const validateListCoursesQuery = runValidation(schemas.listCoursesQuery, "query");
const validateListTermsQuery = runValidation(schemas.listTermsQuery, "query");

module.exports = {
  validateListCoursesQuery,
  validateListTermsQuery,
};
