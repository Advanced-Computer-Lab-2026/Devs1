const mongoose = require("mongoose");
const Course = require("../models/Course");
const { announceLinkedCourseUpdate } = require("./courseService");
const { courseSchema } = require("../validators/courseValidator");
const { parseCsv } = require("./csvParser");
const { normalizeCourseCode, courseCodeKey } = require("../utils/courseCode");

// Requirement 128. Columns are matched loosely so "Course Code", "course_code"
// and "code" all resolve to the same field.
const MULTI_VALUE_SEPARATOR = ";";

// Strips spaces, underscores, hyphens and case, e.g. "Course Code" -> "codecode".
const normalizeHeader = (header) =>
  String(header).trim().toLowerCase().replace(/[\s_-]+/g, "");

// Model field -> the header text it is expected to appear under.
const COLUMN_ALIASES = {
  code: ["code", "course code", "course_code"],
  name: ["name", "course name", "course_name", "title"],
  creditHours: ["credithours", "credit hours", "credit_hours", "credits"],
  courseType: ["coursetype", "course type", "course_type", "type"],
  faculty: ["faculty"],
  majors: ["majors", "major"],
  recommendedSemester: [
    "recommendedsemester",
    "recommended semester",
    "recommended_semester",
    "semester",
  ],
  offeringSeasons: ["offeringseason", "offering season", "offering seasons", "season"],
  prerequisites: ["prerequisites", "prerequisite", "prereqs", "prereq"],
  lectureHours: ["lecturehours", "lecture hours", "lecture_hours"],
  tutorialHours: ["tutorialhours", "tutorial hours", "tutorial_hours"],
  labHours: ["labhours", "lab hours", "lab_hours"],
};

// Normalised header text -> model field, built once so lookups are O(1).
const COLUMN_LOOKUP = Object.entries(COLUMN_ALIASES).reduce((lookup, [field, aliases]) => {
  aliases.forEach((alias) => {
    const key = normalizeHeader(alias);
    if (lookup[key] === undefined) lookup[key] = field;
  });
  return lookup;
}, {});

const REQUIRED_COLUMNS = ["code", "name", "creditHours", "courseType"];

// Maps a model field to the header text it was found under, so lookups are O(1).
const buildColumnMap = (headers) => {
  const map = {};

  headers.forEach((header) => {
    const field = COLUMN_LOOKUP[normalizeHeader(header)];
    if (field && map[field] === undefined) {
      map[field] = header;
    }
  });

  return map;
};

const splitMultiValue = (value) =>
  String(value ?? "")
    .split(MULTI_VALUE_SEPARATOR)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

const cellValue = (values, columnMap, field) => {
  const header = columnMap[field];
  return header === undefined ? "" : (values[header] ?? "");
};

// Builds the object handed to courseSchema. prerequisites are handled
// separately because the CSV holds course codes, not ObjectIds.
const buildRowDraft = (values, columnMap) => {
  const draft = {};

  if (columnMap.code !== undefined) draft.code = cellValue(values, columnMap, "code");
  if (columnMap.name !== undefined) draft.name = cellValue(values, columnMap, "name");
  if (columnMap.creditHours !== undefined) {
    draft.creditHours = cellValue(values, columnMap, "creditHours");
  }
  if (columnMap.courseType !== undefined) {
    draft.courseType = cellValue(values, columnMap, "courseType");
  }
  if (columnMap.faculty !== undefined) draft.faculty = cellValue(values, columnMap, "faculty");
  if (columnMap.majors !== undefined) {
    draft.majors = splitMultiValue(cellValue(values, columnMap, "majors"));
  }
  if (columnMap.recommendedSemester !== undefined) {
    const semester = cellValue(values, columnMap, "recommendedSemester");
    if (semester !== "") draft.recommendedSemester = semester;
  }
  if (columnMap.offeringSeasons !== undefined) {
    const seasons = splitMultiValue(cellValue(values, columnMap, "offeringSeasons"));
    if (seasons.length > 0) draft.offeringSeasons = seasons;
  }
  if (columnMap.lectureHours !== undefined) {
    const hours = cellValue(values, columnMap, "lectureHours");
    if (hours !== "") draft.lectureHours = hours;
  }
  if (columnMap.tutorialHours !== undefined) {
    const hours = cellValue(values, columnMap, "tutorialHours");
    if (hours !== "") draft.tutorialHours = hours;
  }
  if (columnMap.labHours !== undefined) {
    const hours = cellValue(values, columnMap, "labHours");
    if (hours !== "") draft.labHours = hours;
  }

  return draft;
};

const readPrerequisiteCodes = (values, columnMap) =>
  splitMultiValue(cellValue(values, columnMap, "prerequisites")).map((code) =>
    normalizeCourseCode(code)
  );

// Parses and validates the whole file without touching the database.
// Returns every row's result plus a flat, row-addressed error list, which is
// what the administrator sees before anything is imported.
const validateCourseCsv = (csvText) => {
  const { headers, rows, errors: parseErrors } = parseCsv(csvText);

  if (parseErrors.length > 0) {
    return {
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      errors: parseErrors,
      detectedColumns: headers,
    };
  }

  const columnMap = buildColumnMap(headers);
  const errors = [];

  REQUIRED_COLUMNS.forEach((field) => {
    if (columnMap[field] === undefined) {
      errors.push({
        row: null,
        field,
        message: `The file is missing the required column "${field}".`,
      });
    }
  });

  if (errors.length > 0) {
    return {
      totalRows: rows.length,
      validRows: [],
      invalidRows: [],
      errors,
      detectedColumns: headers,
    };
  }

  const validRows = [];
  const invalidRows = [];
  // A code repeated inside the file would make the upsert ambiguous, so the
  // second and later occurrences are rejected as row errors.
  const seenCodes = new Map();

  rows.forEach((row) => {
    const draft = buildRowDraft(row.values, columnMap);
    const prerequisiteCodes = readPrerequisiteCodes(row.values, columnMap);
    const rowErrors = [];

    const { error, value } = courseSchema.validate(draft, {
      abortEarly: false,
      allowUnknown: false,
      convert: true,
    });

    if (error) {
      error.details.forEach((detail) => {
        rowErrors.push({
          row: row.lineNumber,
          field: detail.path.join(".") || "row",
          message: detail.message,
        });
      });
    }

    if (value && value.code) {
      const code = normalizeCourseCode(value.code);
      const key = courseCodeKey(code);

      if (seenCodes.has(key)) {
        rowErrors.push({
          row: row.lineNumber,
          field: "code",
          message: `Course code "${code}" also appears on row ${seenCodes.get(
            code
          )}. A code may only appear once per file.`,
        });
      } else {
        seenCodes.set(key, row.lineNumber);
      }

      if (prerequisiteCodes.includes(code)) {
        rowErrors.push({
          row: row.lineNumber,
          field: "prerequisites",
          message: `A course cannot list itself as a prerequisite ("${code}").`,
        });
      }
    }

    if (rowErrors.length > 0) {
      invalidRows.push({ lineNumber: row.lineNumber, errors: rowErrors });
      rowErrors.forEach((entry) => errors.push(entry));
      return;
    }

    validRows.push({
      lineNumber: row.lineNumber,
      course: value,
      prerequisiteCodes,
      // courseSchema fills a blank season cell with the new-course default, so
      // remember whether the row actually supplied seasons. An existing course
      // keeps its stored seasons when the cell is blank (see importCoursesFromCsv).
      seasonsProvided: draft.offeringSeasons !== undefined,
    });
  });

  return {
    totalRows: rows.length,
    validRows,
    invalidRows,
    errors,
    detectedColumns: headers,
  };
};

// ---------------------------------------------------------------------------
// Import phase
// ---------------------------------------------------------------------------

const IMPORTABLE_FIELDS = [
  "name",
  "creditHours",
  "courseType",
  "faculty",
  "majors",
  "recommendedSemester",
  "offeringSeasons",
  "lectureHours",
  "tutorialHours",
  "labHours",
];

const normalizeCode = normalizeCourseCode;

// A transaction is the only way to make the spec's "if any row is invalid, no
// rows are imported" rule hold for the write phase as well, not just the
// validation phase. It requires a replica set, which MongoDB Atlas always is.
const withTransaction = async (work) => {
  const session = await mongoose.startSession();

  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const toFields = (course, prerequisites) => {
  const fields = {};

  IMPORTABLE_FIELDS.forEach((field) => {
    if (course[field] !== undefined) fields[field] = course[field];
  });

  fields.prerequisites = prerequisites;
  return fields;
};

// Resolves prerequisite codes to ObjectIds. A code may already exist in the
// database, or it may be a course that this very file is about to create, which
// is why new courses get their id assigned up front.
const resolvePrerequisites = async (validRows) => {
  const rowCodes = new Map(
    validRows.map((row) => [courseCodeKey(row.course.code), normalizeCode(row.course.code)])
  );

  const needed = new Map();
  validRows.forEach((row) => {
    row.prerequisiteCodes.forEach((code) => needed.set(courseCodeKey(code), normalizeCode(code)));
  });

  // One lookup covering both the rows themselves and any prerequisite they
  // reference, so an existing course is recognised as an update even when
  // nothing in the file lists it as a prerequisite.
  const existing = await Course.find({}).select("code").lean();

  const idsByCode = new Map();
  const existingCodes = new Set();

  existing.forEach((course) => {
    const key = courseCodeKey(course.code);
    idsByCode.set(key, String(course._id));
    existingCodes.add(key);
  });

  // Pre-allocating the id lets a course reference a course declared later in
  // the same file.
  const newCodes = new Set([...rowCodes.keys()].filter((key) => !existingCodes.has(key)));
  newCodes.forEach((key) => {
    idsByCode.set(key, String(new mongoose.Types.ObjectId()));
  });

  const unresolved = [];

  validRows.forEach((row) => {
    const ids = [];
    const missing = [];

    row.prerequisiteCodes.forEach((code) => {
      const id = idsByCode.get(courseCodeKey(code));
      if (id) {
        ids.push(id);
        return;
      }
      // Not in the database and not a course being created here.
      if (!rowCodes.has(courseCodeKey(code))) {
        missing.push(code);
      }
    });

    if (missing.length > 0) {
      unresolved.push({
        row: row.lineNumber,
        field: "prerequisites",
        message: `Prerequisite ${missing
          .map((code) => `"${code}"`)
          .join(", ")} does not exist in the catalogue and is not in this file.`,
      });
      return;
    }

    row.prerequisiteIds = ids;
  });

  return { idsByCode, newCodes, existingCodes, unresolved };
};

// The two-phase entry point for requirement 128.
//
// Phase 1 validates every row. Phase 2 resolves prerequisites and upserts.
// Nothing is written unless phase 1 produced zero errors AND every
// prerequisite resolved, and the writes themselves run inside a transaction so
// a late failure cannot leave a half-imported catalogue.
const importCoursesFromCsv = async (csvText, options = {}) => {
  const { dryRun = false } = options;

  const report = validateCourseCsv(csvText);

  const result = {
    imported: false,
    dryRun,
    totalRows: report.totalRows,
    validRowCount: report.validRows.length,
    invalidRowCount: report.invalidRows.length,
    created: [],
    updated: [],
    errors: [...report.errors],
    warnings: [],
    detectedColumns: report.detectedColumns,
  };

  // Phase 1 gate: a single invalid row blocks the whole file.
  if (report.errors.length > 0) {
    return result;
  }

  if (report.validRows.length === 0) {
    result.errors.push({ row: null, field: null, message: "There are no rows to import." });
    return result;
  }

  const { idsByCode, existingCodes, unresolved } =
    await resolvePrerequisites(report.validRows);

  // Phase 2 gate: an unresolvable prerequisite also blocks the whole file.
  if (unresolved.length > 0) {
    result.errors.push(...unresolved);
    return result;
  }

  const planned = report.validRows.map((row) => {
    const code = normalizeCode(row.course.code);
    const codeKey = courseCodeKey(code);
    const isNew = !existingCodes.has(codeKey);
    const fields = toFields(row.course, row.prerequisiteIds || []);
    // A blank or absent season cell must not silently reset an existing
    // course's stored seasons (e.g. drop SUMMER) to the new-course default.
    if (!isNew && row.seasonsProvided === false) delete fields.offeringSeasons;
    return {
      lineNumber: row.lineNumber,
      code,
      codeKey,
      isNew,
      fields,
      preAssignedId: idsByCode.get(codeKey),
    };
  });

  if (dryRun) {
    planned.forEach((row) => {
      (row.isNew ? result.created : result.updated).push(row.code);
    });
    return result;
  }

  let changedExistingIds = [];
  try {
    const existingIds = planned.filter((row) => !row.isNew).map((row) => row.preAssignedId);
    const existingCourses = existingIds.length
      ? await Course.find({ _id: { $in: existingIds } }).lean() : [];
    const byId = new Map(existingCourses.map((course) => [String(course._id), course]));
    changedExistingIds = planned.filter((row) => !row.isNew && Object.entries(row.fields).some(([field, value]) =>
      JSON.stringify(byId.get(String(row.preAssignedId))?.[field]) !== JSON.stringify(value)))
      .map((row) => row.preAssignedId);
  } catch (error) { console.error("Failed to inspect imported course changes for notifications:", error); }

  const operations = planned.map((row) => ({
    updateOne: {
      filter: row.isNew ? { code: row.code } : { _id: row.preAssignedId },
      update: {
        $set: row.fields,
        // Only applied when the document is inserted, which is how a new course
        // keeps the id its prerequisites were already resolved against.
        $setOnInsert: { _id: new mongoose.Types.ObjectId(row.preAssignedId) },
      },
      upsert: true,
      runValidators: true,
    },
  }));

  const writeResult = await withTransaction(async (session) =>
    // ordered: true stops at the first failure, so the transaction aborts
    // rather than attempting the remaining rows.
    Course.bulkWrite(operations, { session, ordered: true })
  );

  // Guard: if fewer documents were touched than rows supplied, something went
  // wrong even though bulkWrite reported success. Throw so the transaction rolls
  // back instead of committing a partial import.
  const touched = writeResult.upsertedCount + writeResult.matchedCount;
  if (touched !== planned.length) {
    throw new Error(
      `Import aborted: expected to write ${planned.length} course(s) but ${touched} were written.`
    );
  }

  planned.forEach((row) => {
    (row.isNew ? result.created : result.updated).push(row.code);
  });

  result.imported = true;
  if (changedExistingIds.length) await announceLinkedCourseUpdate(changedExistingIds);
  return result;
};

module.exports = {
  MULTI_VALUE_SEPARATOR,
  REQUIRED_COLUMNS,
  normalizeHeader,
  buildColumnMap,
  buildRowDraft,
  readPrerequisiteCodes,
  validateCourseCsv,
  IMPORTABLE_FIELDS,
  normalizeCode,
  toFields,
  withTransaction,
  resolvePrerequisites,
  importCoursesFromCsv,
};


