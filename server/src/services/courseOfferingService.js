const { formatTime } = require("../utils/timeFormat");
const mongoose = require("mongoose");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const Schedule = require("../models/Schedule");
const BachelorOffering = require("../models/BachelorOffering");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const { notifyAffectedUsers } = require("./notificationService");
const { semesterForMajor } = require("./curriculumService");
const { isAllowedSlotTimePair } = require("../constants/slotTimes");
const { isLectureRoom, isTeachingRoom } = require("../constants/roomRules");
const { assertNoApprovedReservationConflictsForOffering } = require("./roomService");

const announceAssignedOfferingChange = async (offering, course) => {
  try {
    const studentIds = await Schedule.find({ "entries.courseOffering": offering._id }).distinct("student");
    if (!studentIds.length) return;
    await require("./calendarService").autoSyncStudentsSchedules(studentIds.map((id) => ({ studentId: id })));
    const [students, assignments] = await Promise.all([
      Student.find({ _id: { $in: studentIds } }).select("user").lean(),
      AdvisorAssignment.find({ student: { $in: studentIds }, status: "ACTIVE" }).select("advisor").lean(),
    ]);
    const advisors = assignments.length ? await Advisor.find({ _id: { $in: assignments.map((item) => item.advisor) } }).select("user").lean() : [];
    await notifyAffectedUsers({ recipientUserIds: [...students.map((student) => student.user), ...advisors.map((advisor) => advisor.user)],
      type: "ASSIGNED_COURSE_OFFERING_UPDATED", title: "Assigned course offering updated",
      message: `The ${course.code} offering in an assigned schedule was updated. Review its current details.`,
      relatedEntity: { entityType: "CourseOffering", entityId: offering._id } });
  } catch (error) { console.error("Failed to announce assigned offering change:", error); }
};
const groupSignature = (groups) => JSON.stringify(groups.map((group) => [
  String(group._id || ""), group.type, group.major, group.frequency, group.groupNumber,
  group.lectureGroupNumber, group.day, group.startTime, group.endTime, group.room,
  group.maximumCapacity, group.assignedStudentCount,
]));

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

const describeGroup = (group) => `${group.major ? `${group.major} ` : ""}${group.type} group ${group.groupNumber}`;

const describeSlot = (group) =>
  `${group.major ? `${group.major} ` : ""}${group.type} group ${group.groupNumber} (${group.day} ${formatTime(group.startTime)}-${formatTime(group.endTime)})`;

const lectureGroupNumberFor = (group, groups) => {
  if (group.type === "LECTURE") return Number(group.groupNumber);
  if (group.type === "TUTORIAL") return Number(group.lectureGroupNumber);
  const pairedTutorial = (groups || []).find(
    (candidate) =>
      candidate.type === "TUTORIAL" &&
      candidate.major === group.major &&
      Number(candidate.groupNumber) === Number(group.groupNumber)
  );
  return pairedTutorial
    ? Number(pairedTutorial.lectureGroupNumber)
    : Number(group.groupNumber);
};

const logicalGroupKey = (group) =>
  `${group.major || "LEGACY"}:${Number(group.groupNumber)}`;

const majorGroupKey = (major, number) => `${major || "LEGACY"}:${Number(number)}`;

const describeLogicalGroup = (rows) => {
  const group = rows?.[0] || {};
  return `${group.major ? `${group.major} ` : ""}${group.type || ""} group ${group.groupNumber}`.trim();
};

const normalizedStudyGroupNumber = (value) => {
  const number = Number(String(value ?? "").trim());
  return Number.isInteger(number) && number >= 1 && number <= 999
    ? number
    : null;
};

const buildRequiredGroupCounts = (course) => {
  // These are logical group counts, not timetable rows. A course may have
  // several parallel lecture groups and every logical group may have more
  // than one weekly/biweekly row.
  return {
    LECTURE: (course?.lectureHours ?? 0) > 0 ? 1 : 0,
    TUTORIAL: 0,
    LAB: 0,
  };
};

const buildRequiredSlotCounts = (course) => ({
  LECTURE: Math.ceil((course?.lectureHours ?? 0) / HOURS_PER_GROUP),
  TUTORIAL: Math.round((course?.tutorialHours ?? 0) / HOURS_PER_GROUP),
  LAB: Math.round((course?.labHours ?? 0) / HOURS_PER_GROUP),
});

const groupRowsByLogicalNumber = (groups, type) => {
  const grouped = new Map();
  (groups || [])
    .filter((group) => group.type === type)
    .forEach((group) => {
      const key = logicalGroupKey(group);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(group);
    });
  return grouped;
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
  // CourseOffering.findById returns embedded Mongoose subdocuments, while the
  // offering list API passes lean/plain objects. Convert both forms to the
  // same plain data before spreading fields such as type and groupNumber.
  const sourceGroups = (groups || []).map((group) =>
    typeof group?.toObject === "function" ? group.toObject() : group
  );
  groups = sourceGroups.map((group) => ({
    ...group,
    major: group.major || inferGroupMajor(group, sourceGroups, eligibleGroups),
  }));
  const requiredSlots = buildRequiredSlotCounts(course);
  const warnings = [];

  COMPONENT_TYPES.forEach((type) => {
    const field = GROUP_HOUR_FIELD[type];
    const logicalGroups = groupRowsByLogicalNumber(groups, type);
    const requiredSlotCount = requiredSlots[type];

    if (type === "LECTURE" && requiredSlotCount > 0) {
      const eligibleLectureKeys = new Map();
      (eligibleGroups || []).forEach((group) => {
        const number = normalizedStudyGroupNumber(group.studyGroup);
        if (number === null) {
          warnings.push(
            `${group.major} study group ${group.studyGroup} must be a number from 1 to 999 so its lecture group number can be fixed.`
          );
          return;
        }
        eligibleLectureKeys.set(majorGroupKey(group.major, number), {
          major: group.major,
          number,
        });
      });

      eligibleLectureKeys.forEach(({ major, number }, key) => {
        const hasLegacyNumber = [...logicalGroups.values()].some(
          (rows) => !rows[0]?.major && Number(rows[0]?.groupNumber) === number
        );
        if (!logicalGroups.has(key) && !hasLegacyNumber) {
          warnings.push(`${major} study group ${number} needs Lecture group ${number}.`);
        }
      });
      logicalGroups.forEach((rows, key) => {
        const isLegacyEligible =
          !rows[0]?.major &&
          [...eligibleLectureKeys.values()].some(
            (eligible) => eligible.number === Number(rows[0]?.groupNumber)
          );
        if (!eligibleLectureKeys.has(key) && !isLegacyEligible) {
          warnings.push(
            `${describeLogicalGroup(rows)} must match an eligible major and study group.`
          );
        }
      });

      if (logicalGroups.size > eligibleLectureKeys.size) {
        warnings.push(
          `${course.code} has ${logicalGroups.size} lecture group(s), but only ${eligibleLectureKeys.size} eligible major / study group combination(s).`
        );
      }
    }

    if (requiredSlotCount === 0) {
      if (logicalGroups.size > 0) {
        warnings.push(`${course.code} has no ${field}, so this offering cannot contain ${type.toLowerCase()} groups.`);
      }
      return;
    }

    if (logicalGroups.size === 0) {
      warnings.push(
        `${type}: ${course.code} requires at least one ${type.toLowerCase()} group with ${requiredSlotCount} slot(s) per group.`
      );
      return;
    }

    for (const rows of logicalGroups.values()) {
      const groupLabel = describeLogicalGroup(rows);
      if (rows.length !== requiredSlotCount) {
        warnings.push(
          `${type}: ${course.code} ${groupLabel} requires ${requiredSlotCount} slot(s), but this offering has ${rows.length}.`
        );
      }

      const biweeklyCount = rows.filter((row) => row.frequency === "BIWEEKLY").length;
      if (biweeklyCount > 1) {
        warnings.push(
          `${type}: ${course.code} ${groupLabel} may have at most one biweekly slot.`
        );
      }
      if (type !== "LECTURE" && biweeklyCount > 0) {
        warnings.push(`${type === "LAB" ? "Labs" : "Tutorials"} must be weekly; a ${type.toLowerCase()} slot cannot be biweekly.`);
      }
      if (type === "LECTURE") {
        const requiredBiweekly = course.lectureHours % HOURS_PER_GROUP === 1 ? 1 : 0;
        if (biweeklyCount !== requiredBiweekly) {
          warnings.push(
            `${course.code} ${groupLabel} requires ${requiredBiweekly} biweekly slot(s), but has ${biweeklyCount}.`
          );
        }
      }
    }
  });

  if (requiredSlots.TUTORIAL > 0 && requiredSlots.LAB > 0) {
    const tutorialGroups = groupRowsByLogicalNumber(groups, "TUTORIAL");
    const labGroups = groupRowsByLogicalNumber(groups, "LAB");

    tutorialGroups.forEach((tutorialRows, key) => {
      const tutorial = tutorialRows[0];
      const labRows = labGroups.get(key);
      if (!labRows) {
        warnings.push(
          `${describeLogicalGroup(tutorialRows)} is missing its matching lab group.`
        );
        return;
      }

      const tutorialCapacity = Number(tutorial.maximumCapacity || 0);
      const labCapacity = Number(labRows[0].maximumCapacity || 0);
      if (tutorialCapacity !== labCapacity) {
        warnings.push(
          `${describeLogicalGroup(tutorialRows)} capacity ${tutorialCapacity} must equal its matching lab group capacity ${labCapacity}.`
        );
      }
    });
    labGroups.forEach((labRows, key) => {
      if (!tutorialGroups.has(key)) {
        warnings.push(
          `${describeLogicalGroup(labRows)} is missing its matching tutorial group.`
        );
      }
    });
  }

  if (Number(course?.tutorialHours || 0) > 0) {
    groupRowsByLogicalNumber(groups, "LECTURE").forEach((lectureRows) => {
      const lecture = lectureRows[0];
      const tutorialGroups = new Map();
      (groups || [])
        .filter(
          (group) =>
            group.type === "TUTORIAL" &&
            (group.major || "LEGACY") === (lecture.major || "LEGACY") &&
            Number(group.lectureGroupNumber) === Number(lecture.groupNumber)
        )
        .forEach((group) => {
          const key = logicalGroupKey(group);
          if (!tutorialGroups.has(key)) tutorialGroups.set(key, group);
        });

      const tutorialCapacity = [...tutorialGroups.values()].reduce(
        (sum, group) => sum + Number(group.maximumCapacity || 0),
        0
      );
      const lectureCapacity = Number(lecture.maximumCapacity || 0);
      if (tutorialCapacity !== lectureCapacity) {
        warnings.push(
          `${describeLogicalGroup(lectureRows)} capacity ${lectureCapacity} must equal its distinct tutorial group capacity ${tutorialCapacity}.`
        );
      }
    });
  }

  return warnings;
};

const assertCurriculumComplete = (course, groups, eligibleGroups) => {
  const warnings = buildCurriculumWarnings(course, groups, eligibleGroups);
  if (warnings.length > 0) {
    throw new OfferingError(`The offering is inconsistent: ${warnings.join(" ")}`);
  }
};

const assertEligibleGroupsMatchCourse = (course, eligibleGroups, season) => {
  if (!course?.majors?.length) return;

  for (const group of eligibleGroups || []) {
    if (!course.majors.includes(group.major)) {
      throw new OfferingError(
        `${course.code} is not offered to the ${group.major} major according to the MET and DMET curriculum sheet.`
      );
    }

    // Summer offerings can serve students from any semester.
    if (season === "SUMMER") continue;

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
  major: group.major || match?.major,
  frequency: group.frequency || match?.frequency || "WEEKLY",
  groupNumber: group.groupNumber,
  lectureGroupNumber:
    group.type === "TUTORIAL"
      ? group.lectureGroupNumber ?? match?.lectureGroupNumber
      : undefined,
  day: group.day,
  startTime: group.startTime,
  endTime: group.endTime,
  room: String(group.room).trim(),
  maximumCapacity: group.maximumCapacity,
  // Enrollment counts are system-managed. Preserve the stored value when an
  // offering is edited and start new groups at zero.
  assignedStudentCount: match?.assignedStudentCount ?? 0,
});


const inferGroupMajor = (group, allGroups, eligibleGroups) => {
  if (group.major) return group.major;

  let candidates = [];
  if (group.type === "LECTURE") {
    candidates = (eligibleGroups || [])
      .filter(
        (eligible) =>
          normalizedStudyGroupNumber(eligible.studyGroup) === Number(group.groupNumber)
      )
      .map((eligible) => eligible.major);
  } else if (group.type === "TUTORIAL") {
    candidates = (allGroups || [])
      .filter(
        (candidate) =>
          candidate.type === "LECTURE" &&
          Number(candidate.groupNumber) === Number(group.lectureGroupNumber) &&
          candidate.major
      )
      .map((candidate) => candidate.major);
  } else {
    candidates = (allGroups || [])
      .filter(
        (candidate) =>
          candidate.type === "TUTORIAL" &&
          Number(candidate.groupNumber) === Number(group.groupNumber) &&
          candidate.major
      )
      .map((candidate) => candidate.major);
    if (candidates.length === 0) {
      candidates = (eligibleGroups || [])
        .filter(
          (eligible) =>
            normalizedStudyGroupNumber(eligible.studyGroup) === Number(group.groupNumber)
        )
        .map((eligible) => eligible.major);
    }
  }

  const uniqueCandidates = [...new Set(candidates)];
  if (uniqueCandidates.length === 1) return uniqueCandidates[0];

  const eligibleMajors = [...new Set((eligibleGroups || []).map((eligible) => eligible.major))];
  return eligibleMajors.length === 1 ? eligibleMajors[0] : undefined;
};

const prepareGroups = (incomingGroups, existingGroups, eligibleGroups = []) => {
  const existing = (existingGroups || []).map((group) =>
    typeof group.toObject === "function" ? group.toObject() : group
  );
  const usedMatches = new Set();

  const prepared = incomingGroups.map((group) => {
    const incomingId = group._id || group.id;
    const match = incomingId
      ? existing.find((candidate) => String(candidate._id) === String(incomingId))
      : existing.find(
          (candidate) =>
            !usedMatches.has(String(candidate._id)) &&
            candidate.type === group.type &&
            Number(candidate.groupNumber) === Number(group.groupNumber) &&
            (!group.major || !candidate.major || candidate.major === group.major) &&
            (group.type !== "TUTORIAL" ||
              Number(candidate.lectureGroupNumber) === Number(group.lectureGroupNumber))
        );
    if (match?._id) usedMatches.add(String(match._id));
    return toStoredGroup(group, match);
  });

  return prepared.map((group) => ({
    ...group,
    major: inferGroupMajor(group, prepared, eligibleGroups),
  }));
};

const assertGroupsAreValid = (groups) => {
  const lectureNumbers = new Set(
    groups
      .filter((group) => group.type === "LECTURE")
      .map((group) => logicalGroupKey(group))
  );
  const tutorialParents = new Map();
  const tutorialNumbersByMajor = new Map();

  groups.forEach((group) => {
    if (!group.major) {
      throw new OfferingError(
        `${describeGroup(group)} must include its major because group numbers can be reused across majors.`
      );
    }

    if (group.type === "TUTORIAL") {
      const tutorialNumber = Number(group.groupNumber);
      const parentLectureNumber = Number(group.lectureGroupNumber);
      const parentKey = majorGroupKey(group.major, parentLectureNumber);
      if (!Number.isInteger(parentLectureNumber) || !lectureNumbers.has(parentKey)) {
        throw new OfferingError(
          `${group.major} Tutorial group ${tutorialNumber} must belong to an existing ${group.major} lecture group.`
        );
      }

      const tutorialKey = majorGroupKey(group.major, tutorialNumber);
      const previousParent = tutorialParents.get(tutorialKey);
      if (
        previousParent !== undefined &&
        previousParent !== parentKey
      ) {
        throw new OfferingError(
          `${group.major} Tutorial group ${tutorialNumber} cannot belong to more than one lecture group. Tutorial numbers must be unique within each major.`
        );
      }
      tutorialParents.set(tutorialKey, parentKey);

      if (!tutorialNumbersByMajor.has(group.major)) {
        tutorialNumbersByMajor.set(group.major, new Set());
      }
      tutorialNumbersByMajor.get(group.major).add(tutorialNumber);
    }

    if (group.type !== "LECTURE" && group.frequency === "BIWEEKLY") {
      throw new OfferingError("Only lecture slots can be biweekly; tutorials and labs must be weekly.");
    }

    if (!isAllowedSlotTimePair(group.startTime, group.endTime)) {
      throw new OfferingError(
        `${describeGroup(group)} must use one of the approved timetable pairs: 08:15–09:45, 10:00–11:30, 11:45–13:15, 13:45–15:15, or 15:45–17:15.`
      );
    }

    const validRoom =
      group.type === "LECTURE" ? isLectureRoom(group.room) : isTeachingRoom(group.room);
    if (!validRoom) {
      throw new OfferingError(
        group.type === "LECTURE"
          ? `${describeGroup(group)} must use a hall room from H1 through H20.`
          : `${describeGroup(group)} must use a teaching room such as c5.101: c2–c7, b1–b4, or d1–d4, with floor 1–3 and room 01–10.`
      );
    }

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

  for (const type of ["LECTURE", "TUTORIAL", "LAB"]) {
    const grouped = groupRowsByLogicalNumber(groups, type);
    for (const rows of grouped.values()) {
      const groupLabel = describeLogicalGroup(rows);
      const capacities = new Set(rows.map((row) => Number(row.maximumCapacity)));
      if (capacities.size > 1) {
        throw new OfferingError(
          `${groupLabel} must use the same maximum capacity for every repeated slot.`
        );
      }

      const biweeklyRows = rows.filter((row) => row.frequency === "BIWEEKLY");
      if (biweeklyRows.length > 1) {
        throw new OfferingError(
          `${groupLabel} may have at most one biweekly slot.`
        );
      }
    }
  }

  tutorialNumbersByMajor.forEach((numbers, major) => {
    const ordered = [...numbers].sort((first, second) => first - second);
    ordered.forEach((number, index) => {
      if (number !== index + 1) {
        throw new OfferingError(
          `${major} tutorial group numbers must be used sequentially from 1. The next available number is ${index + 1}.`
        );
      }
    });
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

      // Repeated rows with the same logical group number describe the same
      // student section and cannot overlap.
      if (
        earlier.type === later.type &&
        logicalGroupKey(earlier) === logicalGroupKey(later)
      ) {
        throw new OfferingError(
          `${describeSlot(earlier)} clashes with ${describeSlot(
            later
          )}: a student in group ${earlier.groupNumber} cannot attend both at once.`
        );
      }

      if (
        ((earlier.type === "TUTORIAL" && later.type === "LAB") ||
          (earlier.type === "LAB" && later.type === "TUTORIAL")) &&
        earlier.major === later.major &&
        Number(earlier.groupNumber) === Number(later.groupNumber)
      ) {
        throw new OfferingError(
          `${describeSlot(earlier)} clashes with ${describeSlot(later)}: tutorial and lab group ${earlier.groupNumber} are attended by the same students.`
        );
      }

      const earlierLectureGroup = lectureGroupNumberFor(earlier, groups);
      const laterLectureGroup = lectureGroupNumberFor(later, groups);
      if (
        (earlier.type === "LECTURE" || later.type === "LECTURE") &&
        earlier.type !== later.type &&
        earlier.major === later.major &&
        ((earlier.type === "LECTURE" && earlierLectureGroup === laterLectureGroup) ||
          (later.type === "LECTURE" && laterLectureGroup === earlierLectureGroup))
      ) {
        throw new OfferingError(
          `${describeSlot(earlier)} clashes with ${describeSlot(later)}: the lecture overlaps a tutorial/lab slot for the same lecture group.`
        );
      }

      // Different logical sections can run in parallel. The room check above
      // still prevents a physical room from being double-booked.
    }
  }
};

const prepareInstructors = (instructors) =>
  instructors.map((instructor) => ({
    fullName: instructor.fullName.trim(),
    email: instructor.email,
    role: String(instructor.role || "DOCTOR").trim().toUpperCase(),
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


const assertCourseIsOfferedInTerm = (course, academicTerm) => {
  if (!academicTerm) {
    throw new OfferingError("Academic term not found.", 404);
  }

  const seasons = course.offeringSeasons || [];

  if (academicTerm.season !== "SUMMER" && seasons.length > 0 && !seasons.includes(academicTerm.season)) {
    throw new OfferingError(
      `${course.code} is not offered in the ${academicTerm.season} season according to the MET and DMET curriculum sheet.`
    );
  }
};


const detectConflicts = async (offering, session = null) => {
  const otherOfferings = await CourseOffering.find({
    _id: { $ne: offering._id },
    academicTerm: offering.academicTerm,
  })
    .select("groups instructors")
    .session(session)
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

const SELECTED_GROUP_FIELDS = {
  LECTURE: "lectureGroupNumber",
  TUTORIAL: "tutorialGroupNumber",
  LAB: "labGroupNumber",
};

// The rows of an offering that a student of `major` attends for the groups
// selected in one schedule entry (every row of a selected group).
const attendedRows = (groups, eligibleGroups, major, entry) =>
  (groups || []).filter((group) => {
    const field = SELECTED_GROUP_FIELDS[group.type];
    if (!field || entry[field] == null || Number(entry[field]) !== Number(group.groupNumber)) return false;
    const groupMajor = mapGroup(group, groups, eligibleGroups).major;
    return !groupMajor || groupMajor === major;
  });

const meetingKey = (row) => `${row.type}|${row.day}|${row.startTime}|${row.endTime}`;

// Requirement 25 (E26): updating a slot must not create a timetable conflict
// or reduce capacity below its assigned-student count. Every schedule that
// holds this offering (advising or standard, any status) is checked: the
// meetings a student attends after the change must not overlap the rest of
// that student's timetable. Only meetings that actually changed are compared,
// so an untouched timetable is never blocked by the edit. Room and
// instructor double-booking stay conflict flags (detectConflicts).
const assertAssignedTimetablesStayValid = async ({ offering, course, previousGroups, groups, session }) => {
  const schedules = await Schedule.find({ "entries.courseOffering": offering._id })
    .select("student academicTerm entries bachelorProject")
    .session(session)
    .lean();
  if (!schedules.length) return;

  const students = await Student.find({ _id: { $in: schedules.map((schedule) => schedule.student) } })
    .select("studentId major")
    .session(session)
    .lean();
  const studentById = new Map(students.map((student) => [String(student._id), student]));
  const ownId = String(offering._id);
  const otherOfferingIds = [...new Set(schedules.flatMap((schedule) => schedule.entries
    .map((entry) => String(entry.courseOffering))
    .filter((id) => id !== ownId)))];
  const bachelorIds = [...new Set(schedules
    .map((schedule) => schedule.bachelorProject?.offering)
    .filter(Boolean)
    .map(String))];
  const [otherOfferings, bachelorOfferings] = await Promise.all([
    otherOfferingIds.length
      ? CourseOffering.find({ _id: { $in: otherOfferingIds } })
        .select("course groups eligibleGroups")
        .populate("course", "code")
        .session(session)
        .lean()
      : [],
    bachelorIds.length
      ? BachelorOffering.find({ _id: { $in: bachelorIds } }).select("academicTerm meetings").session(session).lean()
      : [],
  ]);
  const offeringById = new Map(otherOfferings.map((item) => [String(item._id), item]));
  const bachelorById = new Map(bachelorOfferings.map((item) => [String(item._id), item]));
  const eligibleGroups = offering.eligibleGroups || [];
  const label = (row, code) => `${code} ${row.type ? `${row.type.toLowerCase()} group ${row.groupNumber}` : "meeting"} (${row.day} ${formatTime(row.startTime)}-${formatTime(row.endTime)})`;

  const clashingStudents = [];
  const clashDescriptions = new Set();
  const capacityHolders = new Map();

  for (const schedule of schedules) {
    const student = studentById.get(String(schedule.student));
    const major = student?.major;
    const ownEntries = schedule.entries.filter((entry) => String(entry.courseOffering) === ownId);
    const newRows = ownEntries.flatMap((entry) => attendedRows(groups, eligibleGroups, major, entry));
    newRows.forEach((row) => {
      const key = String(row._id);
      if (!capacityHolders.has(key)) capacityHolders.set(key, new Set());
      capacityHolders.get(key).add(String(schedule.student));
    });

    const oldKeys = new Set(ownEntries
      .flatMap((entry) => attendedRows(previousGroups, eligibleGroups, major, entry))
      .map(meetingKey));
    const changedRows = newRows.filter((row) => !oldKeys.has(meetingKey(row)));
    if (!changedRows.length) continue;

    const timetable = newRows
      .filter((row) => !changedRows.includes(row))
      .map((row) => ({ ...row, label: label(row, course.code) }));
    for (const entry of schedule.entries) {
      if (String(entry.courseOffering) === ownId) continue;
      const other = offeringById.get(String(entry.courseOffering));
      if (!other) continue;
      attendedRows(other.groups, other.eligibleGroups, major, entry)
        .forEach((row) => timetable.push({ ...row, label: label(row, other.course?.code || "Another course") }));
    }
    const bachelor = schedule.bachelorProject?.offering
      ? bachelorById.get(String(schedule.bachelorProject.offering))
      : null;
    if (bachelor && String(bachelor.academicTerm) === String(schedule.academicTerm)) {
      (bachelor.meetings || []).forEach((meeting) =>
        timetable.push({ ...meeting, label: label(meeting, "Bachelor project") }));
    }

    let clashes = false;
    changedRows.forEach((row, index) => {
      const others = [...timetable, ...changedRows.slice(index + 1).map((item) => ({ ...item, label: label(item, course.code) }))];
      others.forEach((other) => {
        if (!slotsOverlap(row, other)) return;
        clashes = true;
        clashDescriptions.add(`${label(row, course.code)} would clash with ${other.label}`);
      });
    });
    if (clashes) clashingStudents.push(student?.studentId || String(schedule.student));
  }

  if (clashingStudents.length) {
    const examples = [...clashDescriptions].slice(0, 3).join("; ");
    const more = clashDescriptions.size > 3 ? ` and ${clashDescriptions.size - 3} more clash(es)` : "";
    throw new OfferingError(
      `This slot change would create a timetable conflict for ${clashingStudents.length} assigned student(s) ` +
        `(for example ${clashingStudents.slice(0, 3).join(", ")}): ${examples}${more}. ` +
        "Nothing was saved. Choose a time that does not clash, or move these students first.",
      409
    );
  }

  // The stored counter is checked by assertGroupsAreValid; schedules are
  // also counted here so a stale counter cannot let capacity drop below the
  // students who really hold the group.
  const previousCapacity = new Map((previousGroups || []).map((row) => [String(row._id), Number(row.maximumCapacity)]));
  for (const row of groups) {
    const holders = capacityHolders.get(String(row._id))?.size || 0;
    const before = previousCapacity.get(String(row._id));
    if (before !== undefined && Number(row.maximumCapacity) < before && holders > Number(row.maximumCapacity)) {
      throw new OfferingError(
        `${describeGroup(row)} has ${holders} assigned student(s), so its maximum capacity cannot be reduced to ${row.maximumCapacity}. Nothing was saved.`,
        409
      );
    }
  }
};

// Requirement 26 (E27): a slot with assigned students cannot be deleted until
// those assignments are moved or removed. A full update or slot edit that
// drops a held slot, or changes its group number or major so that the
// students' selected group no longer contains it, is refused. Holdings are
// read from the schedules themselves (advising or standard, any status); the
// stored counter is also honoured so the rule matches the slot DELETE guard.
const assertHeldSlotsKept = async ({
  offering, previousGroups, previousEligibleGroups, groups, eligibleGroups, session,
}) => {
  const schedules = await Schedule.find({ "entries.courseOffering": offering._id })
    .select("student entries")
    .session(session)
    .lean();
  const students = schedules.length
    ? await Student.find({ _id: { $in: schedules.map((schedule) => schedule.student) } })
      .select("major")
      .session(session)
      .lean()
    : [];
  const majorByStudent = new Map(students.map((student) => [String(student._id), student.major]));
  const ownId = String(offering._id);
  const holders = new Map();

  for (const schedule of schedules) {
    const major = majorByStudent.get(String(schedule.student));
    for (const entry of schedule.entries.filter((item) => String(item.courseOffering) === ownId)) {
      const keptIds = new Set(attendedRows(groups, eligibleGroups, major, entry).map((row) => String(row._id)));
      attendedRows(previousGroups, previousEligibleGroups, major, entry).forEach((row) => {
        const key = String(row._id);
        if (keptIds.has(key)) return;
        if (!holders.has(key)) holders.set(key, new Set());
        holders.get(key).add(String(schedule.student));
      });
    }
  }

  const newById = new Map(groups.map((row) => [String(row._id), row]));
  const blocked = [];
  for (const row of previousGroups || []) {
    const key = String(row._id);
    const before = mapGroup(row, previousGroups, previousEligibleGroups);
    const next = newById.get(key);
    const after = next ? mapGroup(next, groups, eligibleGroups) : null;
    const identityChanged = !after || after.type !== before.type ||
      Number(after.groupNumber) !== Number(before.groupNumber) || after.major !== before.major;
    const count = Math.max(holders.get(key)?.size || 0, identityChanged ? Number(row.assignedStudentCount) || 0 : 0);
    if (count > 0) blocked.push({ row: { ...row, major: before.major }, count, removed: !next });
  }
  if (!blocked.length) return;

  const details = blocked.slice(0, 3).map(({ row, count, removed }) =>
    `${describeSlot(row)} ${removed ? "cannot be removed" : "cannot change its group number or major"} because it has ${count} assigned student(s)`);
  const more = blocked.length > 3 ? ` and ${blocked.length - 3} more slot(s)` : "";
  throw new OfferingError(
    `${details.join("; ")}${more}. Move or remove these student assignments first. Nothing was saved.`,
    409
  );
};

// Requirement 27 (E28): unpublishing is blocked when it would invalidate an
// active or processed schedule. Every Schedule status (NOT_STARTED through
// PROCESSED/REOPENED) is either in progress or processed, so any advising or
// standard schedule holding an entry for this offering blocks it. A published
// standard template is what normal students' processed schedules are created
// from (E31) and is revalidated on each assignment, so it blocks too.
const PUBLICATION_LABELS = { DRAFT: "Draft", UNPUBLISHED: "Unpublished", CANCELLED: "Cancelled" };
const assertUnpublishAllowed = async ({ offering, publicationStatus, session }) => {
  if (offering.publicationStatus !== SCHEDULABLE_STATUS || publicationStatus === SCHEDULABLE_STATUS) return;

  const [schedules, templates] = await Promise.all([
    Schedule.find({ "entries.courseOffering": offering._id }).select("scheduleType").session(session).lean(),
    StandardScheduleTemplate.countDocuments({
      "courses.courseOffering": offering._id,
      publicationStatus: SCHEDULABLE_STATUS,
    }).session(session),
  ]);
  if (!schedules.length && !templates) return;

  const advising = schedules.filter((schedule) => schedule.scheduleType === "ADVISING").length;
  const uses = [];
  if (schedules.length) {
    uses.push(`${schedules.length} student schedule(s) use it (${advising} advising, ${schedules.length - advising} standard)`);
  }
  if (templates) uses.push(`${templates} published standard schedule template(s) reference it`);
  throw new OfferingError(
    `This offering cannot be set to ${PUBLICATION_LABELS[publicationStatus] || publicationStatus} because ${uses.join(" and ")}. ` +
      `Remove the course from ${schedules.length && templates ? "these schedules and templates" : schedules.length ? "these schedules" : "these templates"} first. Nothing was saved.`,
    409
  );
};

const mapGroup =(group, allGroups = [], eligibleGroups = []) => {
  const maximumCapacity = group.maximumCapacity ?? 0;
  const assignedStudentCount = group.assignedStudentCount ?? 0;

  return {
    id: String(group._id),
    type: group.type,
    major: group.major || inferGroupMajor(group, allGroups, eligibleGroups),
    frequency: group.frequency || "WEEKLY",
    groupNumber: group.groupNumber,
    lectureGroupNumber:
      group.type === "TUTORIAL" ? group.lectureGroupNumber ?? null : null,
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
  const storedGroups = offering.groups || [];
  const eligibleGroups = offering.eligibleGroups || [];
  const groups = storedGroups.map((group) =>
    mapGroup(group, storedGroups, eligibleGroups)
  );
  const cohortType = ["LECTURE", "TUTORIAL", "LAB"].find((type) =>
    groups.some((group) => group.type === type)
  );
  // A cohort attends every component. Capacity totals therefore count the
  // lecture section once (or the first available component if no lecture
  // exists), rather than adding lecture, tutorial, and lab capacities.
  const logicalGroupRows = cohortType
    ? [...groupRowsByLogicalNumber(groups, cohortType).values()].map((rows) => rows[0])
    : [];
  const totalCapacity = logicalGroupRows.reduce(
    (sum, group) => sum + group.maximumCapacity,
    0
  );
  const totalAssignedStudents = logicalGroupRows.reduce(
    (sum, group) => sum + group.assignedStudentCount,
    0
  );
  const curriculumWarnings = course
    ? buildCurriculumWarnings(course, groups, eligibleGroups)
    : [];
  const seasonAllowed =
    !course?.offeringSeasons?.length ||
    !offering.academicTerm?.season ||
    course.offeringSeasons.includes(offering.academicTerm.season);
  const validationWarnings = [...curriculumWarnings];
  if (!seasonAllowed && offering.academicTerm?.season) {
    validationWarnings.push(
      `${course.code} is not offered in the ${offering.academicTerm.season} season according to the MET and DMET curriculum sheet.`
    );
  }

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
      role: instructor.role || "DOCTOR",
    })),
    eligibleGroups: eligibleGroups.map((group) => ({
      major: group.major,
      semester: group.semester,
      studyGroup: group.studyGroup,
    })),
    publicationStatus: offering.publicationStatus,
    groups,
    conflictFlags: offering.conflictFlags || [],
    // Only a published offering can be scheduled into a student timetable.
    courseSeasonAllowed:
      seasonAllowed,
    isSchedulable:
      offering.publicationStatus === SCHEDULABLE_STATUS &&
      validationWarnings.length === 0,
    curriculum: course
      ? {
          requiredGroupCounts: buildRequiredGroupCounts(course),
          actualGroupCounts: Object.fromEntries(
            COMPONENT_TYPES.map((type) => [
              type,
              groupRowsByLogicalNumber(groups, type).size,
            ])
          ),
          requiredSlotCounts: buildRequiredSlotCounts(course),
          actualSlotCounts: countGroupsByType(groups),
          isComplete: validationWarnings.length === 0,
        }
      : undefined,
    curriculumWarnings: validationWarnings,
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

const COURSE_POPULATE =
  "code name creditHours lectureHours tutorialHours labHours offeringSeasons";
const TERM_POPULATE = "academicYear season";

const getOfferingOrFail = async (offeringId, session = null) => {
  if (!mongoose.isObjectIdOrHexString(offeringId)) {
    throw new OfferingError("Course offering not found.", 404);
  }

  const offering = await CourseOffering.findById(offeringId).session(session);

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

const assertNoRoomReservationConflicts = async ({ academicTermId, groups, session }) => {
  try {
    await assertNoApprovedReservationConflictsForOffering({ academicTermId, items: groups, session });
  } catch (error) {
    if (error?.statusCode) {
      throw new OfferingError(error.message, error.statusCode);
    }
    throw error;
  }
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
  const groups = prepareGroups(payload.groups, [], eligibleGroups);

  assertEligibleGroupsMatchCourse(course, eligibleGroups, academicTerm.season);
  assertGroupsAreValid(groups);
  assertCurriculumComplete(course, groups, eligibleGroups);
  assertPublishable({
    course,
    publicationStatus,
    instructors,
    eligibleGroups,
    groups,
  });

  const persistOffering = async (session = null) => {
    if (publicationStatus === "PUBLISHED") {
      await assertNoRoomReservationConflicts({
        academicTermId: academicTerm._id,
        groups,
        session,
      });
    }

    let created;
    try {
      if (session) {
        [created] = await CourseOffering.create(
          [
            {
              course: course._id,
              academicTerm: academicTerm._id,
              instructors,
              eligibleGroups,
              publicationStatus,
              groups,
            },
          ],
          { session }
        );
      } else {
        created = await CourseOffering.create({
          course: course._id,
          academicTerm: academicTerm._id,
          instructors,
          eligibleGroups,
          publicationStatus,
          groups,
        });
      }
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new OfferingError(
          "This course already has an offering in the selected academic term.",
          409
        );
      }
      throw error;
    }

    created.conflictFlags = await detectConflicts(created, session);
    await created.save(session ? { session } : undefined);
    return created;
  };

  const offering =
    publicationStatus === "PUBLISHED"
      ? await runOfferingTransaction((session) => persistOffering(session))
      : await persistOffering(null);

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

  const mappedOfferings = offerings.map((offering) =>
    mapOffering(offering, offering.course)
  );

  return filters.schedulableOnly
    ? mappedOfferings.filter((offering) => offering.isSchedulable)
    : mappedOfferings;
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

// Requirement 25: the timetable check, capacity check and save run in one
// transaction. Assigning a student also writes this offering's seat counters
// in a transaction, so a concurrent assignment and slot move conflict and one
// of them is retried against the other's committed state.
const runOfferingTransaction = async (work) => {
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

const updateCourseOffering = async (offeringId, payload) => {
  const { offering, course, changed } = await runOfferingTransaction(async (session) => {
    const offering = await getOfferingOrFail(offeringId, session);
    const course = await getCourseOrFail(offering.course);
    const previous = offering.toObject();

    const publicationStatus =
      payload.publicationStatus || offering.publicationStatus;
    const instructors = payload.instructors
      ? prepareInstructors(payload.instructors)
      : offering.instructors;
    const eligibleGroups = payload.eligibleGroups
      ? prepareEligibleGroups(payload.eligibleGroups)
      : offering.eligibleGroups;
    const groups = payload.groups
      ? prepareGroups(payload.groups, offering.groups, eligibleGroups)
      : offering.groups.map((group) => group.toObject());

    const offeringTerm = await AcademicTerm.findById(offering.academicTerm).session(session);
    assertCourseIsOfferedInTerm(course, offeringTerm);
    await assertUnpublishAllowed({ offering, publicationStatus, session });
    assertEligibleGroupsMatchCourse(course, eligibleGroups);
    // Checked before the structure rules so the admin sees why a held slot
    // cannot go rather than a numbering message.
    if (payload.groups || payload.eligibleGroups) {
      await assertHeldSlotsKept({
        offering,
        previousGroups: previous.groups,
        previousEligibleGroups: previous.eligibleGroups,
        groups,
        eligibleGroups,
        session,
      });
    }
    assertGroupsAreValid(groups);
    assertCurriculumComplete(course, groups, eligibleGroups);
    assertPublishable({
      course,
      publicationStatus,
      instructors,
      eligibleGroups,
      groups,
    });
    if (payload.groups) {
      await assertAssignedTimetablesStayValid({
        offering, course, previousGroups: previous.groups, groups, session,
      });
    }
    if (publicationStatus === "PUBLISHED") {
      await assertNoRoomReservationConflicts({
        academicTermId: offering.academicTerm,
        groups,
        session,
      });
    }

    offering.publicationStatus = publicationStatus;
    offering.instructors = instructors;
    offering.eligibleGroups = eligibleGroups;
    offering.groups = groups;
    offering.conflictFlags = await detectConflicts(offering, session);
    offering.markModified("groups");
    await offering.save({ session });

    const saved = offering.toObject();
    const changed = ["publicationStatus", "instructors", "eligibleGroups", "groups"].some((field) =>
      JSON.stringify(previous[field]) !== JSON.stringify(saved[field]));
    return { offering, course, changed };
  });

  if (changed) await announceAssignedOfferingChange(offering, course);

  return mapOffering(offering, course);
};

// Adds a slot, or replaces the slot identified by its persisted id. A type and
// group number are not enough to identify a lecture anymore: a 3-hour lecture
// course legitimately has both a weekly and a biweekly lecture row.
const upsertCourseOfferingGroup = async (offeringId, group) => {
  const { offering, course, changed } = await runOfferingTransaction(async (session) => {
    const offering = await getOfferingOrFail(offeringId, session);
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

      const [prepared] = prepareGroups(
        [group],
        [existingGroups[targetIndex]],
        offering.eligibleGroups
      );
      groups = existingGroups.map((existing, index) =>
        index === targetIndex ? prepared : existing
      );
    } else {
      const [prepared] = prepareGroups([group], [], offering.eligibleGroups);
      groups = [...existingGroups, prepared];
    }

    await assertHeldSlotsKept({
      offering,
      previousGroups: existingGroups,
      previousEligibleGroups: offering.eligibleGroups,
      groups,
      eligibleGroups: offering.eligibleGroups,
      session,
    });
    assertGroupsAreValid(groups);
    assertCurriculumComplete(course, groups, offering.eligibleGroups);
    assertPublishable({
      course,
      publicationStatus: offering.publicationStatus,
      instructors: offering.instructors,
      eligibleGroups: offering.eligibleGroups,
      groups,
    });
    await assertAssignedTimetablesStayValid({
      offering, course, previousGroups: existingGroups, groups, session,
    });
    if (offering.publicationStatus === "PUBLISHED") {
      await assertNoRoomReservationConflicts({
        academicTermId: offering.academicTerm,
        groups,
        session,
      });
    }

    offering.groups = groups;
    offering.conflictFlags = await detectConflicts(offering, session);
    offering.markModified("groups");
    await offering.save({ session });

    return { offering, course, changed: groupSignature(existingGroups) !== groupSignature(groups) };
  });

  if (changed) {
    await announceAssignedOfferingChange(offering, course);
  }

  return mapOffering(offering, course);
};

// Requirement 26 (E27): a slot or offering with assigned students cannot be
// deleted. Both deletes run in a transaction: assigning a student writes this
// offering's seat counters in a transaction too, so an assignment racing a
// delete conflicts and is retried against the committed state (never both).
const deleteCourseOfferingGroup = async (offeringId, groupId) => {
  const { offering, course } = await runOfferingTransaction(async (session) => {
    const offering = await getOfferingOrFail(offeringId, session);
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

    // Check if any student schedule references this specific group slot. The
    // offering and group number must match in the same entry.
    const groupField =
      targetGroup.type === "LECTURE"
        ? "lectureGroupNumber"
        : targetGroup.type === "TUTORIAL"
        ? "tutorialGroupNumber"
        : "labGroupNumber";

    const scheduleQuery = {
      entries: { $elemMatch: { courseOffering: offering._id, [groupField]: targetGroup.groupNumber } },
    };
    const targetMajor = mapGroup(targetGroup, offering.groups, offering.eligibleGroups).major;
    if (targetMajor) {
      const studentIds = await Student.find({ major: targetMajor }).session(session).distinct("_id");
      scheduleQuery.student = { $in: studentIds };
    }
    const assignedSchedules = await Schedule.countDocuments(scheduleQuery).session(session);

    if (assignedSchedules > 0) {
      throw new OfferingError(
        `Cannot delete ${describeGroup(
          { ...targetGroup.toObject(), major: targetMajor }
        )} because ${assignedSchedules} student schedule(s) are assigned to it. Move or remove these student assignments before deleting this slot.`,
        400
      );
    }

    const groups = offering.groups
      .filter((existing) => String(existing._id) !== String(groupId))
      .map((existing) => existing.toObject());

    assertGroupsAreValid(groups);
    assertCurriculumComplete(course, groups, offering.eligibleGroups);
    assertPublishable({
      course,
      publicationStatus: offering.publicationStatus,
      instructors: offering.instructors,
      eligibleGroups: offering.eligibleGroups,
      groups,
    });

    offering.groups = groups;
    offering.conflictFlags = await detectConflicts(offering, session);
    offering.markModified("groups");
    await offering.save({ session });
    return { offering, course };
  });

  await announceAssignedOfferingChange(offering, course);
  return mapOffering(offering, course);
};

const deleteCourseOffering = async (offeringId) => runOfferingTransaction(async (session) => {
  const offering = await getOfferingOrFail(offeringId, session);

  const linkedTemplates = await StandardScheduleTemplate.countDocuments({
    "courses.courseOffering": offering._id,
  }).session(session);
  if (linkedTemplates > 0) {
    throw new OfferingError(
      `Cannot delete course offering because ${linkedTemplates} standard schedule template(s) reference it. Remove those templates first.`,
      400
    );
  }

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
  }).session(session);

  if (assignedSchedules > 0) {
    throw new OfferingError(
      `Cannot delete course offering because ${assignedSchedules} student schedule(s) are currently assigned to it. Move or remove these student assignments before deleting this offering.`,
      400
    );
  }

  await CourseOffering.findByIdAndDelete(offering._id, { session });

  return {
    message: "Course offering deleted successfully.",
    id: String(offering._id),
  };
});

const assertCourseIsSchedulable = async (courseId, academicTermId) => {
  const offering = await CourseOffering.findOne({
    course: courseId,
    academicTerm: academicTermId,
    publicationStatus: SCHEDULABLE_STATUS,
  }).populate("course", COURSE_POPULATE);

  if (!offering) {
    throw new OfferingError(
      "This course has no published offering in the selected academic term and cannot be scheduled.",
      409
    );
  }

  const term = await AcademicTerm.findById(academicTermId).select("season").lean();
  const allowedSeasons = offering.course?.offeringSeasons || [];
  if (term && allowedSeasons.length > 0 && !allowedSeasons.includes(term.season)) {
    throw new OfferingError(
      `${offering.course.code} is not offered in the ${term.season} season according to the MET and DMET curriculum sheet.`,
      409
    );
  }

  const curriculumWarnings = buildCurriculumWarnings(
    offering.course,
    offering.groups,
    offering.eligibleGroups
  );
  if (curriculumWarnings.length > 0) {
    throw new OfferingError(
      "This published course offering is incomplete and cannot be scheduled until its lecture, tutorial, and lab groups are corrected.",
      409
    );
  }

  return offering;
};

const duplicateCourseOfferings = async ({
  sourceAcademicYear,
  sourceSeason,
  sourceAcademicTerm,
  sourceTermId,
  targetAcademicTerm,
  targetTermId,
}) => {
  const resolvedSourceId = sourceTermId || sourceAcademicTerm;
  let sourceTerm = null;
  if (resolvedSourceId) {
    sourceTerm = await AcademicTerm.findById(resolvedSourceId);
  } else if (sourceAcademicYear && sourceSeason) {
    sourceTerm = await AcademicTerm.findOne({
      academicYear: String(sourceAcademicYear).trim(),
      season: String(sourceSeason).trim().toUpperCase(),
    });
  }

  if (!sourceTerm) {
    throw new OfferingError("Source academic term not found.", 404);
  }

  const resolvedTargetId = targetTermId || targetAcademicTerm;
  if (!resolvedTargetId) {
    throw new OfferingError("Target academic term must be specified.", 400);
  }

  const targetTerm = await AcademicTerm.findById(resolvedTargetId);
  if (!targetTerm) {
    throw new OfferingError("Target academic term not found.", 404);
  }

  if (String(sourceTerm._id) === String(targetTerm._id)) {
    throw new OfferingError(
      "Source and target academic terms cannot be the same term.",
      400
    );
  }

  const allowedSeasons = ["WINTER", "SPRING", "SUMMER"];
  if (!allowedSeasons.includes(sourceTerm.season)) {
    throw new OfferingError(
      `Source term season must be one of ${allowedSeasons.join(", ")}.`,
      400
    );
  }

  const sourceOfferings = await CourseOffering.find({
    academicTerm: sourceTerm._id,
  }).populate("course", COURSE_POPULATE);

  if (sourceOfferings.length === 0) {
    return {
      message: `No course offerings found in source term ${sourceTerm.academicYear} ${sourceTerm.season}.`,
      copiedCount: 0,
      skippedCount: 0,
      copied: [],
      skipped: [],
    };
  }

  const existingTargetOfferings = await CourseOffering.find({
    academicTerm: targetTerm._id,
  })
    .select("course")
    .lean();

  const existingCourseIds = new Set(
    existingTargetOfferings.map((offering) => String(offering.course))
  );

  const copied = [];
  const skipped = [];
  const createdOfferingIds = [];

  for (const sourceOffering of sourceOfferings) {
    const course = sourceOffering.course;
    const courseCode = course?.code || "UNKNOWN";
    const courseName = course?.name || "";

    // 1. Skip if already exists in target term
    if (existingCourseIds.has(String(course?._id || sourceOffering.course))) {
      skipped.push({
        courseCode,
        courseName,
        reason: "Course offering already exists in the target term.",
      });
      continue;
    }

    // 2. Skip if course is not offered in target term's season
    if (
      course?.offeringSeasons &&
      course.offeringSeasons.length > 0 &&
      !course.offeringSeasons.includes(targetTerm.season)
    ) {
      skipped.push({
        courseCode,
        courseName,
        reason: `${courseCode} is not offered in the ${targetTerm.season} season according to the MET and DMET curriculum.`,
      });
      continue;
    }

    // 3. Clone groups with assignedStudentCount reset to 0
    const copiedGroups = (sourceOffering.groups || []).map((group) => {
      const g =
        typeof group.toObject === "function" ? group.toObject() : group;
      return {
        type: g.type,
        frequency: g.frequency || "WEEKLY",
        major: g.major,
        groupNumber: g.groupNumber,
        lectureGroupNumber: g.lectureGroupNumber,
        day: g.day,
        startTime: g.startTime,
        endTime: g.endTime,
        room: g.room,
        maximumCapacity: g.maximumCapacity,
        assignedStudentCount: 0,
      };
    });

    const copiedInstructors = (sourceOffering.instructors || []).map(
      (inst) => ({
        fullName: inst.fullName,
        email: inst.email,
        role: inst.role || "DOCTOR",
      })
    );

    const copiedEligibleGroups = (sourceOffering.eligibleGroups || []).map(
      (eg) => ({
        major: eg.major,
        semester: eg.semester,
        studyGroup: eg.studyGroup,
      })
    );

    const newOffering = new CourseOffering({
      course: course._id,
      academicTerm: targetTerm._id,
      instructors: copiedInstructors,
      eligibleGroups: copiedEligibleGroups,
      publicationStatus: "DRAFT",
      groups: copiedGroups,
      conflictFlags: [],
    });

    await newOffering.save();

    existingCourseIds.add(String(course._id));
    createdOfferingIds.push(newOffering._id);
  }

  // 4. Run conflict detection on all newly copied offerings in the target term
  for (const offeringId of createdOfferingIds) {
    const offering = await CourseOffering.findById(offeringId);
    if (!offering) continue;
    const flags = await detectConflicts(offering);
    if (flags.length > 0) {
      offering.conflictFlags = flags;
      await offering.save();
    }

    const populatedOffering = await CourseOffering.findById(
      offeringId
    ).populate("course", "code name");
    copied.push({
      id: String(offering._id),
      courseCode: populatedOffering.course?.code,
      courseName: populatedOffering.course?.name,
      conflictFlags: flags,
      conflictsDetected: flags.length > 0,
    });
  }

  const message = `Duplication complete. ${copied.length} offering(s) copied as draft, ${skipped.length} offering(s) skipped.`;

  return {
    message,
    copiedCount: copied.length,
    skippedCount: skipped.length,
    copied,
    skipped,
  };
};

module.exports = {
  OfferingError,
  HOURS_PER_GROUP,
  buildRequiredGroupCounts,
  buildCurriculumWarnings,
  mapOfferingGroup: mapGroup,
  assertGroupsAreValid,
  createCourseOffering,
  listCourseOfferings,
  getCourseOfferingById,
  updateCourseOffering,
  upsertCourseOfferingGroup,
  deleteCourseOfferingGroup,
  deleteCourseOffering,
  assertCourseIsSchedulable,
  duplicateCourseOfferings,
};




