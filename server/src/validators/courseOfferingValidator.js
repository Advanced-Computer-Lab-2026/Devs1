const Joi = require("joi");
const {
  SLOT_START_TIMES,
  SLOT_END_TIMES,
  isAllowedSlotTimePair,
} = require("../constants/slotTimes");
const {
  LECTURE_ROOM_PATTERN,
  TEACHING_ROOM_PATTERN,
} = require("../constants/roomRules");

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
  ...readOnlyFields("id", "_id", "remainingCapacity", "assignedStudentCount"),
  type: Joi.string().trim().uppercase().valid(...COMPONENT_TYPES).required(),
  frequency: Joi.when("type", {
    is: "LECTURE",
    then: Joi.string().trim().uppercase().valid("WEEKLY", "BIWEEKLY").default("WEEKLY"),
    otherwise: Joi.string().trim().uppercase().valid("WEEKLY").default("WEEKLY"),
  }),
  // Keep optional for legacy clients/records. The service infers this when
  // there is a single eligible major and rejects ambiguous new groups.
  major: Joi.string().trim().uppercase().valid(...MAJORS),
  groupNumber: Joi.number().integer().min(1).max(999).required(),
  lectureGroupNumber: Joi.when("type", {
    is: "TUTORIAL",
    then: Joi.number().integer().min(1).max(999).required(),
    otherwise: Joi.forbidden(),
  }),
  day: Joi.string().trim().uppercase().valid(...DAYS).required(),
  startTime: Joi.string()
    .pattern(TIME_PATTERN)
    .valid(...SLOT_START_TIMES)
    .required()
    .messages({
      "string.pattern.base": "Start time must use the 24 hour HH:mm format.",
    }),
  endTime: Joi.string()
    .pattern(TIME_PATTERN)
    .valid(...SLOT_END_TIMES)
    .required()
    .messages({
      "string.pattern.base": "End time must use the 24 hour HH:mm format.",
    }),
  room: Joi.string()
    .trim()
    .required()
    .when("type", {
      is: "LECTURE",
      then: Joi.string().pattern(LECTURE_ROOM_PATTERN).messages({
        "string.pattern.base": "Lecture rooms must use H1 through H20 (for example, H15).",
      }),
      otherwise: Joi.string().pattern(TEACHING_ROOM_PATTERN).messages({
        "string.pattern.base":
          "Tutorial and lab rooms must use c2–c7, b1–b4, or d1–d4 followed by .101–.310 (for example, c5.101).",
      }),
    }),
  maximumCapacity: Joi.number().integer().min(0).max(5000).required(),
}).required();

const instructorSchema = Joi.object({
  ...readOnlyFields("id"),
  fullName: Joi.string().trim().min(2).max(120).required(),
  email: staffEmailSchema.required(),
  role: Joi.string().trim().uppercase().valid("DOCTOR", "TA").default("DOCTOR"),
}).required();

const eligibleGroupSchema = Joi.object({
  ...readOnlyFields("id"),
  major: Joi.string().trim().uppercase().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  studyGroup: Joi.string().trim().min(1).max(40).required(),
}).required();

// Joi 18 requires a comparator function for multi-key uniqueness, and the
// custom text has to be attached with .messages() rather than passed inline.
const sameSlotTime = (first, second) =>
  first.type === second.type &&
  first.major === second.major &&
  first.groupNumber === second.groupNumber &&
  first.lectureGroupNumber === second.lectureGroupNumber &&
  first.day === second.day &&
  first.startTime === second.startTime;

const sameEmail = (first, second) => first.email === second.email;

const studyGroupKey = (value) => {
  const normalized = String(value ?? "").trim();
  const number = Number(normalized);
  return Number.isInteger(number) && number > 0
    ? String(number)
    : normalized.toUpperCase();
};

const sameEligibleGroup = (first, second) =>
  first.major === second.major &&
  studyGroupKey(first.studyGroup) === studyGroupKey(second.studyGroup);

const groupsSchema = Joi.array()
  .items(offeringGroupSchema)
  .max(200)
  .unique(sameSlotTime)
  .custom((groups, helpers) => {
    const invalid = groups.find(
      (group) => !isAllowedSlotTimePair(group.startTime, group.endTime)
    );
    if (invalid) {
      return helpers.error("array.slotTimePair", {
        startTime: invalid.startTime,
        endTime: invalid.endTime,
      });
    }
    return groups;
  })
  .messages({
    "array.unique": "Duplicate slot schedule for the same group number cannot be added.",
    "array.slotTimePair":
      "Each slot must use one of the approved timetable pairs: 08:15–09:45, 10:00–11:30, 11:45–13:15, 13:45–15:15, or 15:45–17:15.",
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
      "Each major can list a study group number only once, regardless of semester.",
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

  duplicateOfferings: Joi.object({
    sourceAcademicYear: Joi.string()
      .trim()
      .pattern(/^\d{4}\/\d{4}$/)
      .messages({
        "string.pattern.base":
          "Source academic year must use the YYYY/YYYY format (for example, 2024/2025).",
      }),
    sourceSeason: Joi.string()
      .trim()
      .uppercase()
      .valid("WINTER", "SPRING", "SUMMER")
      .messages({
        "any.only": "Source season must be one of WINTER, SPRING, or SUMMER.",
      }),
    sourceAcademicTerm: identifierSchema,
    sourceTermId: identifierSchema,
    targetAcademicTerm: identifierSchema,
    targetTermId: identifierSchema,
  })
    .and("sourceAcademicYear", "sourceSeason")
    .custom((value, helpers) => {
      const hasSource =
        value.sourceAcademicTerm ||
        value.sourceTermId ||
        (value.sourceAcademicYear && value.sourceSeason);
      if (!hasSource) {
        return helpers.message(
          "Either a source academic term ID or both source academic year and source season must be provided."
        );
      }
      const hasTarget = value.targetAcademicTerm || value.targetTermId;
      if (!hasTarget) {
        return helpers.message(
          "Target academic term must be specified (targetAcademicTerm or targetTermId)."
        );
      }
      return value;
    })
    .required(),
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
const validateDuplicateOfferings = runValidation(
  schemas.duplicateOfferings,
  "body"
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
  validateDuplicateOfferings,
};

