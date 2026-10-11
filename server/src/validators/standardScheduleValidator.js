const mongoose = require("mongoose");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const AcademicTerm = require("../models/AcademicTerm");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const { buildCurriculumWarnings } = require("../services/courseOfferingService");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const normalizeStudyGroup = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 999
    ? String(number)
    : "";
};

const timeToMinutes = (time) => {
  const match = String(time || "").match(/^(\d{2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const overlaps = (first, second) =>
  first.start < second.end && second.start < first.end;

const requiredSlotCount = (hours) => Math.ceil(Number(hours || 0) / 2);

const templateIdentityKey = (data) => {
  const courses = (data.courses || [])
    .map((entry) => ({
      courseOffering: String(entry.courseOffering),
      lecture: entry.lectureGroupNumber == null || entry.lectureGroupNumber === "" ? null : Number(entry.lectureGroupNumber),
      tutorial: entry.tutorialGroupNumber == null || entry.tutorialGroupNumber === "" ? null : Number(entry.tutorialGroupNumber),
      lab: entry.labGroupNumber == null || entry.labGroupNumber === "" ? null : Number(entry.labGroupNumber),
    }))
    .sort((left, right) => left.courseOffering.localeCompare(right.courseOffering));

  return JSON.stringify({
    academicTerm: String(data.academicTerm),
    major: String(data.major).toUpperCase(),
    semester: Number(data.semester),
    groupNumber: Number(data.groupNumber),
    courses,
  });
};

const validateStandardScheduleTemplateData = async (data, excludeTemplateId = null) => {
  const academicTermId = data.academicTerm;
  const major = String(data.major || "").trim().toUpperCase();
  const semester = Number(data.semester);
  const groupNumber = Number(data.groupNumber);
  const studyGroup = normalizeStudyGroup(groupNumber);
  const publicationStatus = String(data.publicationStatus || "").trim().toUpperCase();
  const courses = Array.isArray(data.courses) ? data.courses : [];

  if (!academicTermId || !mongoose.Types.ObjectId.isValid(academicTermId)) {
    throw httpError(400, "A valid academic term is required.");
  }
  if (!major || !["CS", "DMET"].includes(major)) {
    throw httpError(400, "Major must be CS or DMET.");
  }
  if (!Number.isInteger(semester) || semester < 1 || semester > 10) {
    throw httpError(400, "Semester must be a whole number from 1 to 10.");
  }
  if (!studyGroup) {
    throw httpError(400, "Study group must be a whole number from 1 to 999.");
  }
  if (!["DRAFT", "PUBLISHED"].includes(publicationStatus)) {
    throw httpError(400, "Publication status must be DRAFT or PUBLISHED.");
  }
  if (publicationStatus === "PUBLISHED" && courses.length === 0) {
    throw httpError(400, "A published standard schedule template must contain at least one course offering.");
  }

  const term = await AcademicTerm.findById(academicTermId);
  if (!term) throw httpError(404, "Academic term not found.");

  const scopeQuery = {
    academicTerm: academicTermId,
    major,
    semester,
    groupNumber,
  };

  const seenOfferingIds = new Set();
  const validatedCourses = [];
  const timetableSlots = [];
  let registeredCreditHours = 0;

  for (let index = 0; index < courses.length; index += 1) {
    const entry = courses[index] || {};
    const offeringId = entry.courseOffering;
    const prefix = `Course offering ${index + 1}`;

    if (!offeringId || !mongoose.Types.ObjectId.isValid(offeringId)) {
      throw httpError(400, `${prefix}: a valid course offering ID is required.`);
    }
    const canonicalOfferingId = String(offeringId);
    if (seenOfferingIds.has(canonicalOfferingId)) {
      throw httpError(400, `${prefix}: the same course offering is selected more than once.`);
    }
    seenOfferingIds.add(canonicalOfferingId);

    const offering = await CourseOffering.findById(offeringId);
    if (!offering) throw httpError(404, `${prefix}: offering ${offeringId} was not found.`);

    // Catalogue course is derived only from the selected offering. It remains
    // stored internally because schedules and course deletion checks use it.
    const courseId = offering.course?._id || offering.course;
    if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
      throw httpError(400, `${prefix}: the offering is not linked to a valid catalogue course.`);
    }
    const course = await Course.findById(courseId);
    if (!course) throw httpError(404, `${prefix}: its linked catalogue course was not found.`);

    if (offering.publicationStatus !== "PUBLISHED") {
      throw httpError(400, `${course.code} cannot be scheduled because its offering is not published.`);
    }
    if (String(offering.academicTerm) !== String(academicTermId)) {
      throw httpError(400, `${course.code} belongs to a different academic term.`);
    }

    const allowedSeasons = course.offeringSeasons || [];
    if (allowedSeasons.length && !allowedSeasons.includes(term.season)) {
      throw httpError(400, `${course.code} is not offered in the ${term.season} season according to the catalogue.`);
    }

    const eligible = (offering.eligibleGroups || []).some((group) =>
      String(group.major).toUpperCase() === major &&
      Number(group.semester) === semester &&
      normalizeStudyGroup(group.studyGroup) === studyGroup
    );
    if (!eligible) {
      throw httpError(400, `${course.code} is not eligible for ${major} Semester ${semester} Study Group ${studyGroup}.`);
    }

    const warnings = buildCurriculumWarnings(course, offering.groups, offering.eligibleGroups);
    if (warnings.length) {
      throw httpError(400, `${course.code} has an inconsistent offering. ${warnings.join(" ")}`);
    }

    const groups = offering.groups || [];
    const validateGroup = (type, selectedNumber, requiredHours, parentLectureNumber = null) => {
      const hasHours = Number(requiredHours || 0) > 0;
      if (selectedNumber === undefined || selectedNumber === null || selectedNumber === "") {
        if (hasHours) {
          throw httpError(400, `${course.code} requires a ${type.toLowerCase()} group.`);
        }
        return [];
      }
      if (!hasHours) {
        throw httpError(400, `${course.code} has no ${type.toLowerCase()} hours, so that group must be empty.`);
      }

      const number = Number(selectedNumber);
      if (!Number.isInteger(number) || number < 1 || number > 999) {
        throw httpError(400, `${course.code} has an invalid ${type.toLowerCase()} group number.`);
      }
      if (type === "LECTURE" && number !== groupNumber) {
        throw httpError(400, `${course.code} lecture group is locked to Study Group ${studyGroup}.`);
      }

      const matching = groups.filter((group) =>
        group.type === type &&
        Number(group.groupNumber) === number &&
        (!group.major || String(group.major).toUpperCase() === major)
      );
      if (!matching.length) {
        throw httpError(400, `${course.code} has no ${type.toLowerCase()} group ${number} for ${major}.`);
      }
      const expectedSlots = requiredSlotCount(requiredHours);
      if (expectedSlots > 0 && matching.length < expectedSlots) {
        throw httpError(
          400,
          `${course.code} ${type.toLowerCase()} group ${number} needs ${expectedSlots} slot(s), but its offering has ${matching.length}.`
        );
      }

      if (type === "TUTORIAL") {
        if (!Number.isInteger(Number(parentLectureNumber))) {
          throw httpError(400, `${course.code} tutorial group ${number} requires a selected lecture group.`);
        }
        const mismatchedParent = matching.find(
          (group) => Number(group.lectureGroupNumber) !== Number(parentLectureNumber)
        );
        if (mismatchedParent) {
          throw httpError(
            400,
            `${course.code} tutorial group ${number} belongs to Lecture Group ${mismatchedParent.lectureGroupNumber}, not Lecture Group ${parentLectureNumber}.`
          );
        }
      }

      if (type === "LAB") {
        const expectedLabNumber = Number(course.tutorialHours || 0) > 0
          ? Number(entry.tutorialGroupNumber)
          : groupNumber;
        if (!Number.isInteger(expectedLabNumber) || number !== expectedLabNumber) {
          throw httpError(
            400,
            `${course.code} lab group must match ${Number(course.tutorialHours || 0) > 0 ? "the selected tutorial group" : "the study group"}.`
          );
        }
      }
      return matching;
    };

    const lectureNumber = entry.lectureGroupNumber;
    const tutorialNumber = entry.tutorialGroupNumber;
    const labNumber = entry.labGroupNumber;
    const tutorialGroups = validateGroup("TUTORIAL", tutorialNumber, course.tutorialHours, lectureNumber);
    const lectureGroups = validateGroup("LECTURE", lectureNumber, course.lectureHours);
    const labGroups = validateGroup("LAB", labNumber, course.labHours);

    const creditHours = Number(course.creditHours || 0);
    registeredCreditHours += creditHours;
    validatedCourses.push({
      course: course._id,
      courseOffering: offering._id,
      lectureGroupNumber: lectureNumber === undefined || lectureNumber === null || lectureNumber === "" ? undefined : Number(lectureNumber),
      tutorialGroupNumber: tutorialNumber === undefined || tutorialNumber === null || tutorialNumber === "" ? undefined : Number(tutorialNumber),
      labGroupNumber: labNumber === undefined || labNumber === null || labNumber === "" ? undefined : Number(labNumber),
      creditHours,
    });

    for (const [component, componentGroups] of [
      ["Lecture", lectureGroups],
      ["Tutorial", tutorialGroups],
      ["Lab", labGroups],
    ]) {
      componentGroups.forEach((group) => {
        const start = timeToMinutes(group.startTime);
        const end = timeToMinutes(group.endTime);
        if (start === null || end === null) {
          throw httpError(400, `${course.code} has a ${component.toLowerCase()} slot with an invalid time.`);
        }
        timetableSlots.push({
          label: `${course.code} ${component} Group ${group.groupNumber}`,
          day: String(group.day || "").toUpperCase(),
          start,
          end,
          startTime: group.startTime,
          endTime: group.endTime,
        });
      });
    }
  }

  for (let first = 0; first < timetableSlots.length; first += 1) {
    for (let second = first + 1; second < timetableSlots.length; second += 1) {
      const left = timetableSlots[first];
      const right = timetableSlots[second];
      if (left.day === right.day && overlaps(left, right)) {
        throw httpError(
          400,
          `Schedule clash: ${left.label} (${left.startTime}-${left.endTime}) overlaps ${right.label} (${right.startTime}-${right.endTime}) on ${left.day}.`
        );
      }
    }
  }

  const validated = {
    academicTerm: term._id,
    major,
    semester,
    studyGroup,
    groupNumber,
    name: String(data.name || "").trim() || `${major} Semester ${semester} - Group ${studyGroup}`,
    courses: validatedCourses,
    registeredCreditHours,
    publicationStatus,
  };

  validated.templateIdentityKey = templateIdentityKey(validated);

  // Compare the complete selection after validating the offerings. The
  // fallback supports templates created before templateIdentityKey existed.
  const candidates = await StandardScheduleTemplate.find({
    ...scopeQuery,
    ...(excludeTemplateId && mongoose.Types.ObjectId.isValid(excludeTemplateId)
      ? { _id: { $ne: new mongoose.Types.ObjectId(excludeTemplateId) } }
      : {}),
  }).select("+templateIdentityKey academicTerm major semester groupNumber courses").lean();
  const duplicate = candidates.find((candidate) =>
    candidate.templateIdentityKey === validated.templateIdentityKey ||
    templateIdentityKey(candidate) === validated.templateIdentityKey
  );
  if (duplicate) {
    throw httpError(
      409,
      `A template already exists for ${major} Semester ${semester} Study Group ${studyGroup} with the selected lecture/tutorial/lab groups in this academic term.`
    );
  }

  return validated;
};

module.exports = {
  validateStandardScheduleTemplateData,
  templateIdentityKey,
  httpError,
};
