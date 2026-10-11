const mongoose = require("mongoose");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const Schedule = require("../models/Schedule");
const { semesterForMajor } = require("./curriculumService");

const COMPONENT_TYPES = ["LECTURE", "TUTORIAL", "LAB"];

const SCHEDULABLE_STATUS = "PUBLISHED";

const HOURS_PER_GROUP = 2;

class OfferingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "OfferingError";
    this.status = status;
  }
}

const isDuplicateKey = (error) => error && error.code === 11000;

const timeToMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const slotsOverlap = (first, second) =>
  first.day === second.day &&
  timeToMinutes(first.startTime) < timeToMinutes(second.endTime) &&
  timeToMinutes(second.startTime) < timeToMinutes(first.endTime);

const sameRoom = (first, second) =>
  String(first.room).trim().toLowerCase() ===
  String(second.room).trim().toLowerCase();

const describeGroup = (group) => `${group.type} group ${group.groupNumber}`;

const describeSlot = (group) =>
  `${group.type} group ${group.groupNumber} (${group.day} ${group.startTime}-${group.endTime})`;

const buildRequiredGroupCounts = (course, numGroups = 1) => {
  const multiplier = Math.max(1, numGroups);
  return {
    // Odd lecture-hour courses reserve an additional lecture slot for the
    // biweekly session (3 hours = one weekly + one biweekly lecture).
    LECTURE: Math.ceil((course?.lectureHours ?? 0) / HOURS_PER_GROUP),
    TUTORIAL: multiplier * Math.round((course?.tutorialHours ?? 0) / HOURS_PER_GROUP),
    LAB: multiplier * Math.round((course?.labHours ?? 0) / HOURS_PER_GROUP),
  };
};

const countGroupsByType = (groups) => {
  const counts = { LECTURE: 0, TUTORIAL: 0, LAB: 0 };

  (groups || []).forEach((group) => {
    if (counts[group.type] === undefined) return;
    counts[group.type] += 1;
  });

  return counts;
};

const GROUP_HOUR_FIELD = {
  LECTURE: "lectureHours",
  TUTORIAL: "tutorialHours",
  LAB: "labHours",
};

const buildCurriculumWarnings = (course, groups, eligibleGroups = []) => {
  // A study-group number is not globally unique: MET and DMET can both have
  // a group "5". Count the complete eligible major/semester/study-group key
  // so tutorial/lab groups are required once for each eligible cohort while
  // the common lecture remains shared by the offering.
  const eligibleGroupKeys = new Set(
    (eligibleGroups || [])
      .map((g) =>
        [g.major, g.semester, String(g.studyGroup || "").trim().toUpperCase()].join("|")
      )
      .filter((key) => key !== "||")
  );
  const numGroups = Math.max(1, eligibleGroupKeys.size);
  const required = buildRequiredGroupCounts(course, numGroups);
  const actual = countGroupsByType(groups);

  const warnings = COMPONENT_TYPES.filter((type) => actual[type] !== required[type]).map(
    (type) => {
      const field = GROUP_HOUR_FIELD[type];
      return (
        `${type}: ${course.code} has ${course[field]} of ${field} ` +
        `(${course[field]}/${HOURS_PER_GROUP}), so it needs ${required[type]} ` +
        `${type.toLowerCase()} group(s) but this offering has ${actual[type]}.`
      );
    }
  );

  const lectureGroups = (groups || []).filter((group) => group.type === "LECTURE");
  const biweeklyLectures = lectureGroups.filter((group) => group.frequency === "BIWEEKLY").length;
  const requiredBiweeklyLectures = (course?.lectureHours ?? 0) % HOURS_PER_GROUP === 1 ? 1 : 0;
  if (biweeklyLectures !== requiredBiweeklyLectures) {
    warnings.push(
      `${course.code} requires ${requiredBiweeklyLectures} biweekly lecture group(s), ` +
      `but this offering has ${biweeklyLectures}.`
    );
  }

  const nonLectureBiweekly = (groups || []).filter(
    (group) => group.type !== "LECTURE" && group.frequency === "BIWEEKLY"
  );
  if (nonLectureBiweekly.length > 0) {
    warnings.push("Only lecture groups can be marked biweekly; tutorials and labs must be weekly.");
  }

  return warnings;
};

const assertEligibleGroupsMatchCourse = (course, eligibleGroups) => {
  if (!course?.majors?.length) return;

  for (const group of eligibleGroups || []) {
    if (!course.majors.includes(group.major)) {
      throw new OfferingError(
        `${course.code} is not offered to the ${group.major} major according to the MET and DMET curriculum sheet.`
      );
    }

    const expectedSemester = semesterForMajor(course, group.major);
    if (expectedSemester && Number(group.semester) !== Number(expectedSemester)) {
      throw new OfferingError(
        `${course.code} belongs to Semester ${expectedSemester} for ${group.major}, not Semester ${group.semester}.`
      );
    }
  }
};

const toStoredGroup = (group, match) => ({
  _id: group._id ?? match?._id,
  type: group.type,
  frequency: group.frequency || match?.frequency || "WEEKLY",
  groupNumber: group.groupNumber,
  day: group.day,
  startTime: group.startTime,
  endTime: group.endTime,
  room: String(group.room).trim(),
  maximumCapacity: group.maximumCapacity,
  assignedStudentCount:
    group.assignedStudentCount ?? match?.assignedStudentCount ?? 0,
});


const prepareGroups = (incomingGroups, existingGroups) => {
  const existing = (existingGroups || []).map((group) =>
    typeof group.toObject === "function" ? group.toObject() : group
  );
  const usedMatches = new Set();

  return incomingGroups.map((group) => {
    const incomingId = group._id || group.id;
    const match = incomingId
      ? existing.find((candidate) => String(candidate._id) === String(incomingId))
      : existing.find(
          (candidate) =>
            !usedMatches.has(String(candidate._id)) &&
            candidate.type === group.type &&
            candidate.groupNumber === group.groupNumber
        );
    if (match?._id) usedMatches.add(String(match._id));
    return toStoredGroup(group, match);
  });
};

const assertGroupsAreValid = (groups) => {
  groups.forEach((group) => {
    if (timeToMinutes(group.endTime) <= timeToMinutes(group.startTime)) {
      throw new OfferingError(
        `${describeGroup(group)} must end after it starts.`
      );
    }

    if (group.assignedStudentCount > group.maximumCapacity) {
      throw new OfferingError(
        `${describeGroup(group)} cannot have more assigned students than its maximum capacity.`
      );
    }
  });

  for (let first = 0; first < groups.length; first += 1) {
    for (let second = first + 1; second < groups.length; second += 1) {
      const earlier = groups[first];
      const later = groups[second];

      if (!slotsOverlap(earlier, later)) continue;

      // A double booked room is always a mistake, whatever the group types are.
      if (sameRoom(earlier, later)) {
        throw new OfferingError(
          `Room ${earlier.room} is already booked by ${describeGroup(
            later
          )} at that time.`
        );
      }

      // Slots for the same study group share the same students, so a lecture
      // clashing with that group's tutorial/lab (or a tutorial clashing with
      // that group's lab) can never be attended, even in different rooms.
      if (Number(earlier.groupNumber) === Number(later.groupNumber)) {
        throw new OfferingError(
          `${describeSlot(earlier)} clashes with ${describeSlot(
            later
          )}: a student in group ${earlier.groupNumber} cannot attend both at once.`
        );
      }

      // A lecture is common to the offering, so it clashes with any
      // overlapping tutorial/lab even when tutorial/lab groups are numbered
      // per study group.
      if (earlier.type === "LECTURE" || later.type === "LECTURE") {
        throw new OfferingError(
          `${describeSlot(earlier)} clashes with ${describeSlot(
            later
          )}: the lecture overlaps a tutorial/lab slot students must also attend.`
        );
      }

      // The same component type cannot teach two groups at the same time
      // because the offering's instructors cover all of its groups.
      if (earlier.type === later.type) {
        throw new OfferingError(
          `${describeGroup(earlier)} overlaps with ${describeGroup(later)}.`
        );
      }
    }
  }
};

const prepareInstructors = (instructors) =>
  instructors.map((instructor) => ({
    fullName: instructor.fullName.trim(),
    email: instructor.email,
  }));

const prepareEligibleGroups = (eligibleGroups) =>
  eligibleGroups.map((group) => ({
    major: group.major,
    semester: group.semester,
    studyGroup: group.studyGroup.trim(),
  }));

const assertPublishable = ({
  course,
  publicationStatus,
  instructors,
  eligibleGroups,
  groups,
}) => {
  if (publicationStatus !== SCHEDULABLE_STATUS) return;

  if (!Array.isArray(instructors) || instructors.length === 0) {
    throw new OfferingError(
      "A published course offering needs at least one assigned instructor."
    );
  }

  if (!Array.isArray(eligibleGroups) || eligibleGroups.length === 0) {
    throw new OfferingError(
      "A published course offering needs at least one eligible major / semester group."
    );
  }

  if (!Array.isArray(groups) || groups.length === 0) {
    throw new OfferingError(
      "A published course offering needs at least one lecture, tutorial or lab group."
    );
  }

  const curriculumGaps = buildCurriculumWarnings(course, groups, eligibleGroups);

  if (curriculumGaps.length > 0) {
    throw new OfferingError(
      `This offering does not yet match the MET and DMET curriculum sheet. ${curriculumGaps.join(" ")}`
    );
  }
};


// Every course can run in summer; winter and spring follow the curriculum sheet.
const assertCourseIsOfferedInTerm = (course, academicTerm) => {
  if (!academicTerm) {
    throw new OfferingError("Academic term not found.", 404);
  }

  const seasons = course.offeringSeasons || [];

  if (
    academicTerm.season !== "SUMMER" &&
    seasons.length > 0 &&
    !seasons.includes(academicTerm.season)
  ) {
    throw new OfferingError(
      `${course.code} is not offered in the ${academicTerm.season} season according to the MET and DMET curriculum sheet.`
    );
  }
};


const detectConflicts = async (offering) => {
  const otherOfferings = await CourseOffering.find({
    _id: { $ne: offering._id },
    academicTerm: offering.academicTerm,
  })
    .select("groups instructors")
    .lean();

  const instructorEmails = new Set(
    (offering.instructors || []).map((instructor) => instructor.email)
  );
  const flags = new Set();

  const candidateGroups = (offering.groups || []).map((group) =>
    typeof group.toObject === "function" ? group.toObject() : group
  );

  for (const group of candidateGroups) {
    for (const other of otherOfferings) {
      const sharesInstructor = (other.instructors || []).some((instructor) =>
        instructorEmails.has(instructor.email)
      );

      for (const otherGroup of other.groups || []) {
        if (!slotsOverlap(group, otherGroup)) continue;

        if (sameRoom(group, otherGroup)) {
          flags.add("ROOM_CONFLICT");
        }

        if (sharesInstructor) {
          flags.add("INSTRUCTOR_CONFLICT");
        }
      }
    }
  }

  return [...flags];
};

const mapGroup = (group) => {
  const maximumCapacity = group.maximumCapacity ?? 0;
  const assignedStudentCount = group.assignedStudentCount ?? 0;

  return {
    id: String(group._id),
    type: group.type,
    frequency: group.frequency || "WEEKLY",
    groupNumber: group.groupNumber,
    day: group.day,
    startTime: group.startTime,
    endTime: group.endTime,
    room: group.room,
    maximumCapacity,
    assignedStudentCount,
    remainingCapacity: Math.max(0, maximumCapacity - assignedStudentCount),
  };
};


const mapOffering = (offering, course) => {
  const groups = (offering.groups || []).map(mapGroup);
  const totalCapacity = groups.reduce(
    (sum, group) => sum + group.maximumCapacity,
    0
  );
  const totalAssignedStudents = groups.reduce(
    (sum, group) => sum + group.assignedStudentCount,
    0
  );
  const eligibleGroupKeys = new Set(
    (offering.eligibleGroups || [])
      .map((g) =>
        [g.major, g.semester, String(g.studyGroup || "").trim().toUpperCase()].join("|")
      )
      .filter((key) => key !== "||")
  );
  const numGroups = Math.max(1, eligibleGroupKeys.size);
  const curriculumWarnings = course
    ? buildCurriculumWarnings(course, groups, offering.eligibleGroups)
    : [];

  return {
    id: String(offering._id),
    course: String(offering.course?._id ?? offering.course),
    academicTerm: String(offering.academicTerm?._id ?? offering.academicTerm),
    courseDetails: offering.course?.code
      ? {
          code: offering.course.code,
          name: offering.course.name,
          creditHours: offering.course.creditHours,
        }
      : undefined,
    academicTermDetails: offering.academicTerm?.season
      ? {
          academicYear: offering.academicTerm.academicYear,
          season: offering.academicTerm.season,
        }
      : undefined,
    instructors: (offering.instructors || []).map((instructor) => ({
      fullName: instructor.fullName,
      email: instructor.email,
    })),
    eligibleGroups: (offering.eligibleGroups || []).map((group) => ({
      major: group.major,
      semester: group.semester,
      studyGroup: group.studyGroup,
    })),
    publicationStatus: offering.publicationStatus,
    groups,
    conflictFlags: offering.conflictFlags || [],
    // Only a published offering can be scheduled into a student timetable.
    isSchedulable: offering.publicationStatus === SCHEDULABLE_STATUS,
    curriculum: course
      ? {
          requiredGroupCounts: buildRequiredGroupCounts(course, numGroups),
          actualGroupCounts: countGroupsByType(groups),
          isComplete: curriculumWarnings.length === 0,
        }
      : undefined,
    curriculumWarnings,
    totalCapacity,
    totalAssignedStudents,
    totalRemainingCapacity: Math.max(
      0,
      totalCapacity - totalAssignedStudents
    ),
    createdAt: offering.createdAt,
    updatedAt: offering.updatedAt,
  };
};

const COURSE_POPULATE = "code name creditHours lectureHours tutorialHours labHours";
const TERM_POPULATE = "academicYear season";

const getOfferingOrFail = async (offeringId) => {
  if (!mongoose.isObjectIdOrHexString(offeringId)) {
    throw new OfferingError("Course offering not found.", 404);
  }

  const offering = await CourseOffering.findById(offeringId);

  if (!offering) {
    throw new OfferingError("Course offering not found.", 404);
  }

  return offering;
};

const getCourseOrFail = async (courseId) => {
  const course = await Course.findById(courseId);

  if (!course) {
    throw new OfferingError("Course not found.", 404);
  }

  return course;
};

const createCourseOffering = async (payload) => {
  const [course, academicTerm] = await Promise.all([
    Course.findById(payload.course),
    AcademicTerm.findById(payload.academicTerm),
  ]);

  if (!course) {
    throw new OfferingError("Course not found.", 404);
  }

  if (!academicTerm) {
    throw new OfferingError("Academic term not found.", 404);
  }

  assertCourseIsOfferedInTerm(course, academicTerm);

  const duplicate = await CourseOffering.exists({
    course: course._id,
    academicTerm: academicTerm._id,
  });

  if (duplicate) {
    throw new OfferingError(
      "This course already has an offering in the selected academic term.",
      409
    );
  }

  const publicationStatus = payload.publicationStatus || "DRAFT";
  const instructors = prepareInstructors(payload.instructors);
  const eligibleGroups = prepareEligibleGroups(payload.eligibleGroups);
  const groups = prepareGroups(payload.groups, []);

  assertEligibleGroupsMatchCourse(course, eligibleGroups);
  assertGroupsAreValid(groups);
  assertPublishable({
    course,
    publicationStatus,
    instructors,
    eligibleGroups,
    groups,
  });

  let offering;

  try {
    offering = await CourseOffering.create({
      course: course._id,
      academicTerm: academicTerm._id,
      instructors,
      eligibleGroups,
      publicationStatus,
      groups,
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new OfferingError(
        "This course already has an offering in the selected academic term.",
        409
      );
    }
    throw error;
  }

  offering.conflictFlags = await detectConflicts(offering);
  await offering.save();

  return mapOffering(offering, course);
};

const listCourseOfferings = async (filters = {}) => {
  const query = {};

  if (filters.course) query.course = filters.course;
  if (filters.academicTerm) query.academicTerm = filters.academicTerm;

  if (filters.schedulableOnly) {
    query.publicationStatus = SCHEDULABLE_STATUS;
  } else if (filters.publicationStatus) {
    query.publicationStatus = filters.publicationStatus;
  }

  if (filters.major || filters.semester || filters.studyGroup) {
    query.eligibleGroups = {
      $elemMatch: {
        ...(filters.major ? { major: filters.major } : {}),
        ...(filters.semester ? { semester: filters.semester } : {}),
        ...(filters.studyGroup ? { studyGroup: filters.studyGroup } : {}),
      },
    };
  }

  const offerings = await CourseOffering.find(query)
    .populate("course", COURSE_POPULATE)
    .populate("academicTerm", TERM_POPULATE)
    .sort({ academicTerm: -1, course: 1 })
    .lean();

  return offerings.map((offering) => mapOffering(offering, offering.course));
};

const getCourseOfferingById = async (offeringId) => {
  if (!mongoose.isObjectIdOrHexString(offeringId)) {
    throw new OfferingError("Course offering not found.", 404);
  }

  const offering = await CourseOffering.findById(offeringId)
    .populate("course", COURSE_POPULATE)
    .populate("academicTerm", TERM_POPULATE);

  if (!offering) {
    throw new OfferingError("Course offering not found.", 404);
  }

  return mapOffering(offering, offering.course);
};

const updateCourseOffering = async (offeringId, payload) => {
  const offering = await getOfferingOrFail(offeringId);
  const course = await getCourseOrFail(offering.course);

  const publicationStatus =
    payload.publicationStatus || offering.publicationStatus;
  const instructors = payload.instructors
    ? prepareInstructors(payload.instructors)
    : offering.instructors;
  const eligibleGroups = payload.eligibleGroups
    ? prepareEligibleGroups(payload.eligibleGroups)
    : offering.eligibleGroups;
  const groups = payload.groups
    ? prepareGroups(payload.groups, offering.groups)
    : offering.groups.map((group) => group.toObject());

  const offeringTerm = await AcademicTerm.findById(offering.academicTerm);
  assertCourseIsOfferedInTerm(course, offeringTerm);
  assertEligibleGroupsMatchCourse(course, eligibleGroups);
  assertGroupsAreValid(groups);
  assertPublishable({
    course,
    publicationStatus,
    instructors,
    eligibleGroups,
    groups,
  });

  offering.publicationStatus = publicationStatus;
  offering.instructors = instructors;
  offering.eligibleGroups = eligibleGroups;
  offering.groups = groups;
  offering.conflictFlags = await detectConflicts(offering);
  offering.markModified("groups");
  await offering.save();

  return mapOffering(offering, course);
};

// Adds a slot, or replaces the slot identified by its persisted id. A type and
// group number are not enough to identify a lecture anymore: a 3-hour lecture
// course legitimately has both a weekly and a biweekly lecture row.
const upsertCourseOfferingGroup = async (offeringId, group) => {
  const offering = await getOfferingOrFail(offeringId);
  const course = await getCourseOrFail(offering.course);

  const incomingId = group._id || group.id;
  const existingGroups = offering.groups.map((existing) =>
    typeof existing.toObject === "function" ? existing.toObject() : existing
  );

  let groups;
  if (incomingId) {
    const targetIndex = existingGroups.findIndex(
      (existing) => String(existing._id) === String(incomingId)
    );
    if (targetIndex < 0) {
      throw new OfferingError("Slot not found on this course offering.", 404);
    }

    const [prepared] = prepareGroups([group], [existingGroups[targetIndex]]);
    groups = existingGroups.map((existing, index) =>
      index === targetIndex ? prepared : existing
    );
  } else {
    const [prepared] = prepareGroups([group], []);
    groups = [...existingGroups, prepared];
  }

  assertGroupsAreValid(groups);
  assertPublishable({
    course,
    publicationStatus: offering.publicationStatus,
    instructors: offering.instructors,
    eligibleGroups: offering.eligibleGroups,
    groups,
  });

  offering.groups = groups;
  offering.conflictFlags = await detectConflicts(offering);
  offering.markModified("groups");
  await offering.save();

  return mapOffering(offering, course);
};

const deleteCourseOfferingGroup = async (offeringId, groupId) => {
  const offering = await getOfferingOrFail(offeringId);
  const course = await getCourseOrFail(offering.course);

  const targetGroup = offering.groups.id(groupId);
  if (!targetGroup) {
    throw new OfferingError("Slot not found on this course offering.", 404);
  }

  // Check if slot has assigned students count
  if (targetGroup.assignedStudentCount > 0) {
    throw new OfferingError(
      `Cannot delete ${describeGroup(
        targetGroup
      )} because it currently has ${targetGroup.assignedStudentCount} assigned student(s). Move or remove these student assignments before deleting this slot.`,
      400
    );
  }

  // Check if any student schedule references this specific group slot
  const groupField =
    targetGroup.type === "LECTURE"
      ? "entries.lectureGroupNumber"
      : targetGroup.type === "TUTORIAL"
      ? "entries.tutorialGroupNumber"
      : "entries.labGroupNumber";

  const assignedSchedules = await Schedule.countDocuments({
    "entries.courseOffering": offering._id,
    [groupField]: targetGroup.groupNumber,
  });

  if (assignedSchedules > 0) {
    throw new OfferingError(
      `Cannot delete ${describeGroup(
        targetGroup
      )} because ${assignedSchedules} student schedule(s) are assigned to it. Move or remove these student assignments before deleting this slot.`,
      400
    );
  }

  const groups = offering.groups
    .filter((existing) => String(existing._id) !== String(groupId))
    .map((existing) => existing.toObject());

  assertGroupsAreValid(groups);
  assertPublishable({
    course,
    publicationStatus: offering.publicationStatus,
    instructors: offering.instructors,
    eligibleGroups: offering.eligibleGroups,
    groups,
  });

  offering.groups = groups;
  offering.conflictFlags = await detectConflicts(offering);
  offering.markModified("groups");
  await offering.save();

  return mapOffering(offering, course);
};

const deleteCourseOffering = async (offeringId) => {
  const offering = await getOfferingOrFail(offeringId);

  // Check if any group within the offering has assigned students
  const totalAssignedStudents = (offering.groups || []).reduce(
    (sum, group) => sum + (group.assignedStudentCount || 0),
    0
  );

  if (totalAssignedStudents > 0) {
    throw new OfferingError(
      `Cannot delete course offering because it currently has ${totalAssignedStudents} assigned student(s) across its slots. Move or remove these student assignments before deleting this offering.`,
      400
    );
  }

  // Check if any student schedule references this course offering
  const assignedSchedules = await Schedule.countDocuments({
    "entries.courseOffering": offering._id,
  });

  if (assignedSchedules > 0) {
    throw new OfferingError(
      `Cannot delete course offering because ${assignedSchedules} student schedule(s) are currently assigned to it. Move or remove these student assignments before deleting this offering.`,
      400
    );
  }

  await CourseOffering.findByIdAndDelete(offering._id);

  return {
    message: "Course offering deleted successfully.",
    id: String(offering._id),
  };
};

const assertCourseIsSchedulable = async (courseId, academicTermId) => {
  const offering = await CourseOffering.findOne({
    course: courseId,
    academicTerm: academicTermId,
    publicationStatus: SCHEDULABLE_STATUS,
  });

  if (!offering) {
    throw new OfferingError(
      "This course has no published offering in the selected academic term and cannot be scheduled.",
      409
    );
  }

  return offering;
};

module.exports = {
  OfferingError,
  HOURS_PER_GROUP,
  buildRequiredGroupCounts,
  buildCurriculumWarnings,
  createCourseOffering,
  listCourseOfferings,
  getCourseOfferingById,
  updateCourseOffering,
  upsertCourseOfferingGroup,
  deleteCourseOfferingGroup,
  deleteCourseOffering,
  assertCourseIsSchedulable,
};




