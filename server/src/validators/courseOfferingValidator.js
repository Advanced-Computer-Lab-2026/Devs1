const Joi = require("joi");

const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const COMPONENT_TYPES = ["LECTURE", "TUTORIAL", "LAB"];

const PUBLICATION_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "UNPUBLISHED",
  "CANCELLED",
];

const MAJORS = ["CS", "DMET"];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const identifierSchema = Joi.string()
  .pattern(/^[0-9a-fA-F]{24}$/)
  .messages({
    "string.pattern.base": "Must be a valid 24 character identifier.",
  });


const staffEmailSchema = Joi.string()
  .trim()
  .lowercase()
  .email({ tlds: false })
  .custom((value, helpers) => {
    if (!value.endsWith("@guc.edu.eg")) {
      return helpers.error("string.gucEmail");
    }
    return value;
  })
  .messages({
    "string.gucEmail": "Instructor email must end in @guc.edu.eg.",
  });


const readOnlyFields = (...keys) =>
  Object.fromEntries(keys.map((key) => [key, Joi.any()]));


const offeringGroupSchema = Joi.object({
  ...readOnlyFields("id", "_id", "remainingCapacity"),
  type: Joi.string().trim().uppercase().valid(...COMPONENT_TYPES).required(),
  groupNumber: Joi.number().integer().min(1).max(99).required(),
  day: Joi.string().trim().uppercase().valid(...DAYS).required(),
  startTime: Joi.string()
    .pattern(TIME_PATTERN)
    .required()
    .messages({
      "string.pattern.base": "Start time must use the 24 hour HH:mm format.",
    }),
  endTime: Joi.string()
    .pattern(TIME_PATTERN)
    .required()
    .messages({
      "string.pattern.base": "End time must use the 24 hour HH:mm format.",
    }),
  room: Joi.string().trim().min(1).max(60).required(),
  maximumCapacity: Joi.number().integer().min(0).max(5000).required(),
  // Optional on purpose: omitting it keeps the already stored enrolment count
  // instead of silently resetting it to zero.
  assignedStudentCount: Joi.number().integer().min(0).max(5000),
}).required();

const instructorSchema = Joi.object({
  ...readOnlyFields("id"),
  fullName: Joi.string().trim().min(2).max(120).required(),
  email: staffEmailSchema.required(),
}).required();

const eligibleGroupSchema = Joi.object({
  ...readOnlyFields("id"),
  major: Joi.string().trim().uppercase().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  studyGroup: Joi.string().trim().min(1).max(40).required(),
}).required();

// Joi 18 requires a comparator function for multi-key uniqueness, and the
// custom text has to be attached with .messages() rather than passed inline.
const sameTypeAndNumber = (first, second) =>
  first.type === second.type && first.groupNumber === second.groupNumber;

const sameEmail = (first, second) => first.email === second.email;

const sameEligibleGroup = (first, second) =>
  first.major === second.major &&
  first.semester === second.semester &&
  first.studyGroup === second.studyGroup;

// A group number is only unique within its own type, so LECTURE 1 and LAB 1
// coexist while a second LECTURE 1 is rejected.
const groupsSchema = Joi.array()
  .items(offeringGroupSchema)
  .max(60)
  .unique(sameTypeAndNumber)
  .messages({
    "array.unique": "A group number can only be used once per group type.",
  });

const instructorsSchema = Joi.array()
  .items(instructorSchema)
  .min(1)
  .max(10)
  .unique(sameEmail)
  .messages({ "array.unique": "Each instructor can only be assigned once." });

const eligibleGroupsSchema = Joi.array()
  .items(eligibleGroupSchema)
  .min(1)
  .max(40)
  .unique(sameEligibleGroup)
  .messages({
    "array.unique":
      "Each major / semester / study group combination can only be listed once.",
  });

const schemas = {
  createOffering: Joi.object({
    ...readOnlyFields(
      "id",
      "_id",
      "courseDetails",
      "academicTermDetails",
      "conflictFlags",
      "isSchedulable",
      "curriculumWarnings",
      "totalCapacity",
      "totalAssignedStudents",
      "totalRemainingCapacity",
      "createdAt",
      "updatedAt"
    ),
    course: identifierSchema.required(),
    academicTerm: identifierSchema.required(),
    instructors: instructorsSchema.required(),
    eligibleGroups: eligibleGroupsSchema.required(),
    publicationStatus: Joi.string()
      .trim()
      .uppercase()
      .valid(...PUBLICATION_STATUSES)
      .default("DRAFT"),
    groups: groupsSchema.default([]),
  }).required(),

  updateOffering: Joi.object({
    ...readOnlyFields(
      "id",
      "_id",
      "course",
      "academicTerm",
      "courseDetails",
      "academicTermDetails",
      "conflictFlags",
      "isSchedulable",
      "curriculumWarnings",
      "totalCapacity",
      "totalAssignedStudents",
      "totalRemainingCapacity",
      "createdAt",
      "updatedAt"
    ),
    instructors: instructorsSchema,
    eligibleGroups: eligibleGroupsSchema,
    publicationStatus: Joi.string()
      .trim()
      .uppercase()
      .valid(...PUBLICATION_STATUSES),
    groups: groupsSchema,
  })
    .min(1)
    .required(),

  upsertGroup: offeringGroupSchema,

  offeringParams: Joi.object({
    offeringId: identifierSchema.required(),
  }).required(),

  groupParams: Joi.object({
    offeringId: identifierSchema.required(),
    groupId: identifierSchema.required(),
  }).required(),

  listOfferingsQuery: Joi.object({
    course: identifierSchema,
    academicTerm: identifierSchema,
    publicationStatus: Joi.string()
      .trim()
      .uppercase()
      .valid(...PUBLICATION_STATUSES),
    major: Joi.string().trim().uppercase().valid(...MAJORS),
    semester: Joi.number().integer().min(1).max(10),
    studyGroup: Joi.string().trim().min(1).max(40),
    schedulableOnly: Joi.boolean().default(false),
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

const validateCreateOffering = runValidation(schemas.createOffering, "body");
const validateUpdateOffering = runValidation(schemas.updateOffering, "body");
const validateUpsertGroup = runValidation(schemas.upsertGroup, "body");
const validateOfferingParams = runValidation(schemas.offeringParams, "params");
const validateGroupParams = runValidation(schemas.groupParams, "params");
const validateListOfferingsQuery = runValidation(
  schemas.listOfferingsQuery,
  "query"
);

module.exports = {
  DAYS,
  COMPONENT_TYPES,
  PUBLICATION_STATUSES,
  MAJORS,
  validateCreateOffering,
  validateUpdateOffering,
  validateUpsertGroup,
  validateOfferingParams,
  validateGroupParams,
  validateListOfferingsQuery,
};

