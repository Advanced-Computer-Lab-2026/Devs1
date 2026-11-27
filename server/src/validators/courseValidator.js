const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

// A course's credit hours are its lecture + tutorial + lab hours, capped at 8.
const MAX_CREDIT_HOURS = 8;

const OFFERING_SEASONS = ["WINTER", "SPRING", "SUMMER"];
const offeringSeason = Joi.string().trim().uppercase().valid(...OFFERING_SEASONS);

const courseSchema = Joi.object({
  code: Joi.string().trim().uppercase().required().messages({
    "string.empty": "Course code is required.",
    "any.required": "Course code is required.",
  }),
  name: Joi.string().trim().required().messages({
    "string.empty": "Course name is required.",
    "any.required": "Course name is required.",
  }),
  creditHours: Joi.number().min(1).max(MAX_CREDIT_HOURS).integer().required().messages({
    "number.integer": "Credit hours must be a whole number",
    "number.base": "Credit hours must be a number.",
    "number.min": "Credit hours must be at least 1.",
    "number.max": `Credit hours cannot exceed ${MAX_CREDIT_HOURS}.`,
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
  majors: Joi.array().items(Joi.string().valid("CS", "DMET")).default([]),
  recommendedSemester: Joi.number()
    .integer()
    .min(1)
    .max(10)
    .allow(null)
    .optional(),
  // Season names are matched case-insensitively (e.g. "Summer" -> "SUMMER") so
  // a CSV row or form payload stores the canonical enum value.
  offeringSeasons: Joi.array()
    .items(offeringSeason)
    .default(["WINTER", "SPRING"]),
  lectureHours: Joi.number().min(0).max(MAX_CREDIT_HOURS).default(0),
  tutorialHours: Joi.number().min(0).max(MAX_CREDIT_HOURS).default(0),
  labHours: Joi.number().min(0).max(MAX_CREDIT_HOURS).default(0),
  prerequisites: Joi.array().items(Joi.string().hex().length(24)).default([]),
}).custom((values, helpers) => {
  const totalHours =
    Number(values.lectureHours || 0) +
    Number(values.tutorialHours || 0) +
    Number(values.labHours || 0);
  if (Number(values.creditHours) !== totalHours) {
    return helpers.message("Credit hours must equal lecture hours plus tutorial hours plus lab hours.");
  }
  return values;
});

// The CSV arrives as a JSON string rather than a multipart upload so that no
// file upload dependency is needed. MAX_CSV_LENGTH matches the JSON body limit
// configured in server.js, minus room for the JSON envelope.
const MAX_CSV_LENGTH = 4 * 1024 * 1024;

const importCoursesSchema = Joi.object({
  csv: Joi.string()
    .min(1)
    .max(MAX_CSV_LENGTH)
    .required()
    .messages({
      "string.empty": "No CSV content was received.",
      "string.max": `The file is too large. The maximum supported size is ${Math.floor(
        MAX_CSV_LENGTH / (1024 * 1024),
      )} MB.`,
      "any.required": "A CSV file is required.",
    }),
}).required();

const updateCourseSchema = Joi.object({
  code: Joi.string().trim().uppercase(),
  name: Joi.string().trim(),
  creditHours: Joi.number().min(1).max(MAX_CREDIT_HOURS).integer().messages({
    "number.integer": "Credit hours must be a whole number",
    "number.base": "Credit hours must be a number.",
    "number.min": "Credit hours must be at least 1.",
    "number.max": `Credit hours cannot exceed ${MAX_CREDIT_HOURS}.`,
  }),
  courseType: Joi.string().valid("CORE", "ELECTIVE", "HUMA"),
  faculty: Joi.string().trim(),
  majors: Joi.array().items(Joi.string().valid("CS", "DMET")),
  recommendedSemester: Joi.number().integer().min(1).max(10).allow(null),
  offeringSeasons: Joi.array().items(offeringSeason),
  lectureHours: Joi.number().min(0).max(MAX_CREDIT_HOURS),
  tutorialHours: Joi.number().min(0).max(MAX_CREDIT_HOURS),
  labHours: Joi.number().min(0).max(MAX_CREDIT_HOURS),
  prerequisites: Joi.array().items(Joi.string().hex().length(24)),
}).min(1);

const courseListQuerySchema = Joi.object({
  search: Joi.string().trim().min(1).max(80),
  major: Joi.string().trim().uppercase().valid("CS", "DMET"),
  recommendedSemester: Joi.number().integer().min(1).max(10),
  courseType: Joi.string().trim().uppercase().valid("CORE", "ELECTIVE", "HUMA"),
}).required();

const importQuerySchema = Joi.object({
  dryRun: Joi.boolean().default(false),
}).required();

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
  MAX_CSV_LENGTH,
  // Exported so the CSV import (requirement 128) can validate imported rows with
  // exactly the same rules and messages as the manual create form.
  courseSchema,
  validateCreateCourse: validate(courseSchema),
  validateUpdateCourse: validate(updateCourseSchema),
  validateImportCourses: validate(importCoursesSchema),
  validateCourseParams: runValidation(
    Joi.object({ id: objectId.required() }).required(),
    "params",
    "Invalid course identifier."
  ),
  validateCourseListQuery: runValidation(courseListQuerySchema, "query"),
  validateImportQuery: runValidation(importQuerySchema, "query"),
};
