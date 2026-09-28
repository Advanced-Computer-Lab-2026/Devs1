const Joi = require("joi");

const courseSchema = Joi.object({
  code: Joi.string()
    .trim()
    .uppercase()
    .required()
    .messages({
      "string.empty": "Course code is required.",
      "any.required": "Course code is required.",
    }),
  name: Joi.string()
    .trim()
    .required()
    .messages({
      "string.empty": "Course name is required.",
      "any.required": "Course name is required.",
    }),
  creditHours: Joi.number()
    .min(1)
    .required()
    .messages({
      "number.base": "Credit hours must be a number.",
      "number.min": "Credit hours must be at least 1.",
      "any.required": "Credit hours are required.",
    }),
  courseType: Joi.string()
    .valid("CORE", "ELECTIVE", "HUMA")
    .required()
    .messages({
      "any.only": "Course type must be one of CORE, ELECTIVE, or HUMA.",
      "any.required": "Course type is required.",
    }),
  faculty: Joi.string().trim().default("MET"),
  majors: Joi.array()
    .items(Joi.string().valid("CS", "DMET"))
    .default([]),
  recommendedSemester: Joi.number().integer().min(1).max(10).allow(null).optional(),
  offeringSeasons: Joi.array()
    .items(Joi.string().valid("WINTER", "SPRING", "SUMMER"))
    .default(["WINTER", "SPRING"]),
  lectureHours: Joi.number().min(0).default(0),
  tutorialHours: Joi.number().min(0).default(0),
  labHours: Joi.number().min(0).default(0),
  prerequisites: Joi.array()
    .items(Joi.string().hex().length(24))
    .default([]),
});

const updateCourseSchema = Joi.object({
  code: Joi.string().trim().uppercase(),
  name: Joi.string().trim(),
  creditHours: Joi.number().min(0),
  courseType: Joi.string().valid("CORE", "ELECTIVE", "HUMA"),
  faculty: Joi.string().trim(),
  majors: Joi.array().items(Joi.string().valid("CS", "DMET")),
  recommendedSemester: Joi.number().integer().min(1).max(10).allow(null),
  offeringSeasons: Joi.array().items(Joi.string().valid("WINTER", "SPRING", "SUMMER")),
  lectureHours: Joi.number().min(0),
  tutorialHours: Joi.number().min(0),
  labHours: Joi.number().min(0),
  prerequisites: Joi.array().items(Joi.string().hex().length(24)),
}).min(1);

const validate = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.body, {
    abortEarly: false,
    allowUnknown: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: "Invalid course payload.",
      errors: error.details.map(({ message, path }) => ({
        field: path.join("."),
        message,
      })),
    });
  }

  req.body = value;
  next();
};

module.exports = {
  validateCreateCourse: validate(courseSchema),
  validateUpdateCourse: validate(updateCourseSchema),
};
