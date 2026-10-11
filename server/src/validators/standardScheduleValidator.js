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

// Helper: parse HH:mm into minutes from midnight
const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const [hours, minutes] = timeStr.split(":").map(Number);
  return hours * 60 + minutes;
};

// Check if two time intervals on the same day overlap
const intervalsOverlap = (startA, endA, startB, endB) => {
  return startA < endB && startB < endA;
};

/**
 * Validates standard schedule template payload and checks DB constraints:
 * - Academic term exists
 * - Major, semester, study group
 * - Valid courses and offerings in the same term
 * - Selected group numbers exist in offering groups
 * - No duplicate courses in template
 * - Credit hours consistency
 * - No duplicate template for same term, major, semester, study group
 * - Timetable clash detection between selected groups
 */
const validateStandardScheduleTemplateData = async (data, excludeTemplateId = null) => {
  const {
    academicTerm,
    major,
    semester,
    studyGroup,
    groupNumber: rawGroupNumber,
    courses = [],
    publicationStatus = "DRAFT",
    name,
  } = data;

  // 1. Required fields
  if (!academicTerm) {
    throw httpError(400, "Academic term is required.");
  }
  if (!mongoose.Types.ObjectId.isValid(academicTerm)) {
    throw httpError(400, "Invalid academic term ID.");
  }

  const termDoc = await AcademicTerm.findById(academicTerm);
  if (!termDoc) {
    throw httpError(404, "Academic term not found.");
  }

  if (!major || !["CS", "DMET"].includes(major)) {
    throw httpError(400, "Major is required and must be CS or DMET.");
  }

  const semNum = Number(semester);
  if (!semNum || semNum < 1 || semNum > 10) {
    throw httpError(400, "Semester is required and must be between 1 and 10.");
  }

  if (!studyGroup && rawGroupNumber === undefined) {
    throw httpError(400, "Study group or group number is required.");
  }

  const groupString = String(studyGroup || rawGroupNumber).trim();
  const parsedGroupNumber = Number(rawGroupNumber) || parseInt(groupString.replace(/\D/g, ""), 10) || 1;

  if (!["DRAFT", "PUBLISHED"].includes(publicationStatus)) {
    throw httpError(400, "Publication status must be DRAFT or PUBLISHED.");
  }

  // 2. Prevent duplicate conflicting template for same term, major, semester, studyGroup
  const duplicateQuery = {
    academicTerm,
    major,
    semester: semNum,
    groupNumber: parsedGroupNumber,
  };
  if (excludeTemplateId && mongoose.Types.ObjectId.isValid(excludeTemplateId)) {
    duplicateQuery._id = { $ne: new mongoose.Types.ObjectId(excludeTemplateId) };
  }
  const existingDuplicate = await StandardScheduleTemplate.findOne(duplicateQuery);
  if (existingDuplicate) {
    throw httpError(
      409,
      `A standard schedule template already exists for ${major} Semester ${semNum} Group ${groupString} in this academic term.`
    );
  }

  // 3. Validate courses
  if (publicationStatus === "PUBLISHED" && (!courses || courses.length === 0)) {
    throw httpError(400, "A published standard schedule template must include at least one course.");
  }

  const seenCourseIds = new Set();
  const validatedEntries = [];
  const scheduledTimeSlots = []; // For clash detection
  let totalCreditHours = 0;

  for (let i = 0; i < courses.length; i++) {
    const entry = courses[i];
    const { course: courseId, courseOffering: offeringId, lectureGroupNumber, tutorialGroupNumber, labGroupNumber } = entry;

    if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
      throw httpError(400, `Item ${i + 1}: Valid course ID is required.`);
    }
    if (!offeringId || !mongoose.Types.ObjectId.isValid(offeringId)) {
      throw httpError(400, `Item ${i + 1}: Valid course offering ID is required.`);
    }

    const courseIdStr = String(courseId);
    if (seenCourseIds.has(courseIdStr)) {
      throw httpError(400, `Duplicate course detected: course ID ${courseIdStr} is included more than once.`);
    }
    seenCourseIds.add(courseIdStr);

    const courseDoc = await Course.findById(courseId);
    if (!courseDoc) {
      throw httpError(404, `Item ${i + 1}: Course with ID ${courseId} was not found.`);
    }

    const offeringDoc = await CourseOffering.findById(offeringId);
    if (!offeringDoc) {
      throw httpError(404, `Item ${i + 1}: Course offering with ID ${offeringId} was not found.`);
    }

    if (offeringDoc.publicationStatus !== "PUBLISHED") {
      throw httpError(
        400,
        `Item ${i + 1}: ${courseDoc.code} cannot be scheduled because its offering is not published.`
      );
    }

    const offeringWarnings = buildCurriculumWarnings(
      courseDoc,
      offeringDoc.groups,
      offeringDoc.eligibleGroups
    );
    if (offeringWarnings.length > 0) {
      throw httpError(
        400,
        `Item ${i + 1}: ${courseDoc.code} cannot be scheduled because its offering is inconsistent. ${offeringWarnings.join(" ")}`
      );
    }

    if (String(offeringDoc.academicTerm) !== String(academicTerm)) {
      throw httpError(
        400,
        `Item ${i + 1}: Course offering for ${courseDoc.code} does not belong to the selected academic term.`
      );
    }

    const allowedSeasons = courseDoc.offeringSeasons || [];
    if (allowedSeasons.length > 0 && !allowedSeasons.includes(termDoc.season)) {
      throw httpError(
        400,
        `Item ${i + 1}: ${courseDoc.code} is not offered in the ${termDoc.season} season according to the course catalogue.`
      );
    }

    if (String(offeringDoc.course) !== String(courseId)) {
      throw httpError(
        400,
        `Item ${i + 1}: Course offering does not match course ${courseDoc.code}.`
      );
    }

    const normalizedStudyGroup = String(groupString).trim().toUpperCase();
    const isEligibleForTemplate = (offeringDoc.eligibleGroups || []).some(
      (eligible) =>
        eligible.major === major &&
        Number(eligible.semester) === semNum &&
        String(eligible.studyGroup).trim().toUpperCase() === normalizedStudyGroup
    );
    if (!isEligibleForTemplate) {
      throw httpError(
        400,
        `Item ${i + 1}: ${courseDoc.code} is not eligible for ${major} Semester ${semNum} Group ${groupString}.`
      );
    }

    const offeringGroups = offeringDoc.groups || [];

    // Verify groups exist and collect slots for conflict detection
    const requiredHours = {
      LECTURE: Number(courseDoc.lectureHours || 0),
      TUTORIAL: Number(courseDoc.tutorialHours || 0),
      LAB: Number(courseDoc.labHours || 0),
    }[type];

    const verifyGroup = (type, groupNum, selectedLectureGroupNumber = null) => {
      if (groupNum === undefined || groupNum === null) {
        if (requiredHours > 0) {
          throw httpError(
            400,
            `Course ${courseDoc.code} requires a ${type.toLowerCase()} group because it has ${requiredHours} ${type.toLowerCase()} hour(s).`
          );
        }
        return null;
      }
      if (requiredHours === 0) {
        throw httpError(
          400,
          `Course ${courseDoc.code} has no ${type.toLowerCase()} hours, so a ${type.toLowerCase()} group cannot be assigned.`
        );
      }
      const num = Number(groupNum);
      const matching = offeringGroups.filter(
        (g) => g.type === type && Number(g.groupNumber) === num
      );
      if (matching.length === 0) {
        throw httpError(
          400,
          `Course ${courseDoc.code} has no ${type} group numbered ${num}.`
        );
      }

      const requiredSlots =
        type === "LECTURE"
          ? Math.ceil(Number(courseDoc.lectureHours || 0) / 2)
          : Math.round(
              Number(
                courseDoc[type === "TUTORIAL" ? "tutorialHours" : "labHours"] || 0
              ) / 2
            );
      if (requiredSlots > 0 && matching.length < requiredSlots) {
        throw httpError(
          400,
          `Course ${courseDoc.code} requires ${requiredSlots} ${type.toLowerCase()} slot(s) for group ${num}, but its offering has only ${matching.length}.`
        );
      }

      if (type === "LAB" && matching.some((group) => Number(group.groupNumber) !== parsedGroupNumber)) {
        throw httpError(
          400,
          `Course ${courseDoc.code} ${type.toLowerCase()} group must match template Group ${parsedGroupNumber}.`
        );
      }

      if (type === "TUTORIAL") {
        if (selectedLectureGroupNumber === undefined || selectedLectureGroupNumber === null) {
          throw httpError(
            400,
            `Course ${courseDoc.code} tutorial group ${num} requires a lecture group selection.`
          );
        }
        const mismatchedParent = matching.find(
          (group) =>
            group.lectureGroupNumber !== undefined &&
            Number(group.lectureGroupNumber) !== Number(selectedLectureGroupNumber)
        );
        if (mismatchedParent) {
          throw httpError(
            400,
            `Course ${courseDoc.code} tutorial group ${num} belongs to Lecture Group ${mismatchedParent.lectureGroupNumber}, not Lecture Group ${selectedLectureGroupNumber}.`
          );
        }
      }
      return matching;
    };

    const lecGroups = verifyGroup("LECTURE", lectureGroupNumber);
    const tutGroups = verifyGroup("TUTORIAL", tutorialGroupNumber, lectureGroupNumber);
    const labGroups = verifyGroup("LAB", labGroupNumber);

    const creditHours = Number(courseDoc.creditHours || 0);
    totalCreditHours += creditHours;

    validatedEntries.push({
      course: courseDoc._id,
      courseOffering: offeringDoc._id,
      lectureGroupNumber: lectureGroupNumber !== undefined && lectureGroupNumber !== null ? Number(lectureGroupNumber) : undefined,
      tutorialGroupNumber: tutorialGroupNumber !== undefined && tutorialGroupNumber !== null ? Number(tutorialGroupNumber) : undefined,
      labGroupNumber: labGroupNumber !== undefined && labGroupNumber !== null ? Number(labGroupNumber) : undefined,
      creditHours,
    });

    // Collect timetable slots for clash detection
    const addSlots = (groups, label) => {
      if (!groups) return;
      groups.forEach((g) => {
        scheduledTimeSlots.push({
          courseCode: courseDoc.code,
          label: `${courseDoc.code} ${label} (Group ${g.groupNumber})`,
          day: g.day.toUpperCase(),
          startMinutes: timeToMinutes(g.startTime),
          endMinutes: timeToMinutes(g.endTime),
          startTime: g.startTime,
          endTime: g.endTime,
          room: g.room,
        });
      });
    };

    addSlots(lecGroups, "Lecture");
    addSlots(tutGroups, "Tutorial");
    addSlots(labGroups, "Lab");
  }

  // 4. Timetable Clash Detection
  for (let a = 0; a < scheduledTimeSlots.length; a++) {
    for (let b = a + 1; b < scheduledTimeSlots.length; b++) {
      const slotA = scheduledTimeSlots[a];
      const slotB = scheduledTimeSlots[b];
      if (slotA.day === slotB.day) {
        if (intervalsOverlap(slotA.startMinutes, slotA.endMinutes, slotB.startMinutes, slotB.endMinutes)) {
          throw httpError(
            400,
            `Schedule timetable clash detected: "${slotA.label}" and "${slotB.label}" overlap on ${slotA.day} (${slotA.startTime}-${slotA.endTime} vs ${slotB.startTime}-${slotB.endTime}).`
          );
        }
      }
    }
  }

  return {
    academicTerm: termDoc._id,
    major,
    semester: semNum,
    studyGroup: groupString,
    groupNumber: parsedGroupNumber,
    name: name?.trim() || `${major} Semester ${semNum} - Group ${groupString}`,
    courses: validatedEntries,
    registeredCreditHours: totalCreditHours,
    publicationStatus,
  };
};

module.exports = {
  validateStandardScheduleTemplateData,
  httpError,
};
