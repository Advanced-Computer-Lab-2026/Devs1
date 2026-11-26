import ContentSkeleton from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { operationToast } from "../utils/operationToast";
import { findOfferingFieldErrors } from "./courseOfferingFormValidation";
import { listAcademicTerms, listCatalogueCourses } from "../api/catalogueApi";
import {
  COURSE_OFFERING_REQUEST_TIMEOUT_MS,
  createCourseOffering,
  getCourseOfferingErrorMessage,
  getCourseOffering,
  updateCourseOffering,
} from "../api/courseOfferingApi";
import AdminPageShell from "./AdminPageShell";
import {
  COMPONENT_TYPES,
  DAYS,
  HOURS_PER_GROUP,
  MAJORS,
  PUBLICATION_STATUSES,
  SLOT_TIME_PAIRS,
  roomHintForType,
  roomPatternForType,
  requiredSlotCounts,
  statusLabel,
} from "./courseOfferingConstants";
import {
  appendTutorialAndLabRows,
  updateTutorialAndLabCapacity,
} from "./courseOfferingGroupLogic";

const emptyInstructor = { fullName: "", email: "", role: "DOCTOR" };
const emptyEligibleGroup = { major: "CS", semester: "", studyGroup: "1" };
const emptyGroup = {
  type: "LECTURE",
  major: "",
  frequency: "WEEKLY",
  groupNumber: "1",
  lectureGroupNumber: "",
  day: "SUNDAY",
  startTime: "",
  endTime: "",
  room: "",
  maximumCapacity: "",
  assignedStudentCount: "",
};

const toNumber = (value) =>
  value === "" || value === null || value === undefined ? undefined : Number(value);

const toMinutes = (time) => {
  if (!time || typeof time !== "string" || !time.includes(":")) return null;
  const [hours, minutes] = time.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
};

const getInvalidFieldErrors = (formElement) =>
  [...formElement.querySelectorAll(":invalid")]
    .filter((field) => field.willValidate && field.validity)
    .map((field) => {
      const label =
        field.labels?.[0]?.textContent?.replaceAll("*", "").trim() ||
        field.name ||
        field.id ||
        "Field";
      const validity = field.validity;

      if (validity.valueMissing) return `${label} is required.`;
      if (validity.typeMismatch) return `${label} has an invalid value.`;
      if (validity.badInput) return `${label} has an invalid value.`;
      if (validity.patternMismatch) return `${label} has an invalid format.`;
      if (validity.rangeUnderflow) return `${label} must be at least ${field.min}.`;
      if (validity.rangeOverflow) return `${label} must be at most ${field.max}.`;
      if (validity.tooShort) {
        return `${label} must contain at least ${field.minLength} characters.`;
      }
      if (validity.tooLong) {
        return `${label} must contain no more than ${field.maxLength} characters.`;
      }
      if (validity.stepMismatch) {
        return `${label} does not match the required increment.`;
      }
      return `${label} is invalid.`;
    });

const sameRoomName = (first, second) =>
  String(first || "").trim().toLowerCase() ===
  String(second || "").trim().toLowerCase();

const toStudyGroupNumber = (value) => {
  const normalized = String(value ?? "").trim();
  if (!normalized) return null;
  const number = Number(normalized);
  return Number.isInteger(number) && number >= 1 && number <= 999
    ? number
    : null;
};

const normalizedStudyGroup = (value) => {
  const normalized = String(value ?? "").trim();
  const number = toStudyGroupNumber(normalized);
  return number === null ? normalized.toUpperCase() : String(number);
};

const majorGroupKey = (major, number) => `${major || ""}:${Number(number)}`;
const logicalGroupKey = (group) => majorGroupKey(group.major, group.groupNumber);
const groupLabel = (group) =>
  `${group.major ? `${group.major} ` : ""}${group.type} group ${group.groupNumber}`;
const firstAvailableNumber = (values) => {
  const used = new Set(values.map(Number).filter((number) => Number.isInteger(number) && number > 0));
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return candidate;
};

const findEligibleGroupErrors = (eligibleGroups, course) => {
  const errors = [];
  const seen = new Set();

  eligibleGroups.forEach((group) => {
    const studyGroup = String(group.studyGroup ?? "").trim();
    if (!studyGroup) return;

    const duplicateKey = `${group.major}|${normalizedStudyGroup(studyGroup)}`;
    if (seen.has(duplicateKey)) {
      errors.push(
        `${group.major} study group ${studyGroup} is listed more than once.`
      );
    }
    seen.add(duplicateKey);

    if (Number(course?.lectureHours || 0) > 0 && toStudyGroupNumber(studyGroup) === null) {
      errors.push(
        `${group.major} study group ${studyGroup} must be a number from 1 to 999 to match its lecture group number.`
      );
    }
  });

  return [...new Set(errors)];
};

const makeLectureSlots = (major, groupNumber, course) => {
  const slotCount = requiredSlotCounts(course).LECTURE;
  const needsBiweeklySlot = Number(course?.lectureHours || 0) % HOURS_PER_GROUP === 1;

  return Array.from({ length: slotCount }, (_, index) => ({
    ...emptyGroup,
    type: "LECTURE",
    major,
    groupNumber: String(groupNumber),
    frequency:
      needsBiweeklySlot && index === slotCount - 1 ? "BIWEEKLY" : "WEEKLY",
  }));
};

const syncLectureSlots = (groups, eligibleGroups, course) => {
  if (!course || Number(course.lectureHours || 0) === 0) return groups;

  const requiredSlots = requiredSlotCounts(course).LECTURE;
  const expectedGroups = [
    ...new Map(
      eligibleGroups
        .map((group) => ({
          major: group.major,
          number: toStudyGroupNumber(group.studyGroup),
        }))
        .filter((group) => group.major && group.number !== null)
        .map((group) => [majorGroupKey(group.major, group.number), group])
    ).values(),
  ];
  const expected = new Set(
    expectedGroups.map((group) => majorGroupKey(group.major, group.number))
  );
  let nextGroups = groups.filter((group) => {
    if (group.type === "LECTURE") return expected.has(logicalGroupKey(group));
    if (group.type === "TUTORIAL") {
      return expected.has(majorGroupKey(group.major, group.lectureGroupNumber));
    }
    return true;
  });
  if (Number(course.tutorialHours || 0) > 0 && Number(course.labHours || 0) > 0) {
    const tutorialKeys = new Set(
      nextGroups
        .filter((group) => group.type === "TUTORIAL")
        .map(logicalGroupKey)
    );
    nextGroups = nextGroups.filter(
      (group) => group.type !== "LAB" || tutorialKeys.has(logicalGroupKey(group))
    );
  }
  const additions = [];

  expectedGroups.forEach(({ major, number: groupNumber }) => {
    const currentRows = nextGroups.filter(
      (group) =>
        group.type === "LECTURE" &&
        group.major === major &&
        Number(group.groupNumber) === groupNumber
    );
    const slots = makeLectureSlots(major, groupNumber, course);

    for (let index = currentRows.length; index < requiredSlots; index += 1) {
      additions.push({
        ...slots[index],
        maximumCapacity: currentRows[0]?.maximumCapacity ?? "",
        assignedStudentCount: currentRows[0]?.assignedStudentCount ?? 0,
      });
    }
  });

  return [...nextGroups, ...additions];
};

// Mirrors the server's structural and timetable rules closely enough to give
// immediate feedback before the request is submitted.
const findSlotClashes = (groups) => {
  const clashes = [];
  const timed = (groups || []).filter(
    (group) =>
      group &&
      group.day &&
      group.startTime &&
      group.endTime &&
      toMinutes(group.startTime) !== null &&
      toMinutes(group.endTime) !== null
  );

  for (let first = 0; first < timed.length; first += 1) {
    for (let second = first + 1; second < timed.length; second += 1) {
      const earlier = timed[first];
      const later = timed[second];
      if (earlier.day !== later.day) continue;
      const earlierStart = toMinutes(earlier.startTime);
      const earlierEnd = toMinutes(earlier.endTime);
      const laterStart = toMinutes(later.startTime);
      const laterEnd = toMinutes(later.endTime);
      if (!(earlierStart < laterEnd && laterStart < earlierEnd)) continue;

      const earlierLabel = `${groupLabel(earlier)} (${earlier.day} ${formatTime(earlier.startTime)}-${formatTime(earlier.endTime)})`;
      const laterLabel = `${groupLabel(later)} (${later.day} ${formatTime(later.startTime)}-${formatTime(later.endTime)})`;

      if (
        earlier.room &&
        later.room &&
        sameRoomName(earlier.room, later.room)
      ) {
        clashes.push(
          `Room ${String(earlier.room).trim()} is double booked: ${earlierLabel} overlaps ${laterLabel}.`
        );
        continue;
      }

      if (
        earlier.type === later.type &&
        (earlier.major === later.major || !earlier.major || !later.major) &&
        String(earlier.groupNumber) === String(later.groupNumber)
      ) {
        clashes.push(
          `${earlierLabel} clashes with ${laterLabel}: a student in group ${earlier.groupNumber} cannot attend both at once.`
        );
        continue;
      }

      if (
        ((earlier.type === "TUTORIAL" && later.type === "LAB") ||
          (earlier.type === "LAB" && later.type === "TUTORIAL")) &&
        (earlier.major === later.major || !earlier.major || !later.major) &&
        String(earlier.groupNumber) === String(later.groupNumber)
      ) {
        clashes.push(
          `${earlierLabel} clashes with ${laterLabel}: tutorial and lab group ${earlier.groupNumber} are attended by the same students.`
        );
        continue;
      }

      const lectureGroupNumberFor = (group) => {
        if (group.type === "LECTURE") return String(group.groupNumber);
        if (group.type === "TUTORIAL") return String(group.lectureGroupNumber);
        const pairedTutorial = groups.find(
          (candidate) =>
            candidate.type === "TUTORIAL" &&
            (candidate.major === group.major || !candidate.major || !group.major) &&
            String(candidate.groupNumber) === String(group.groupNumber)
        );
        return String(pairedTutorial?.lectureGroupNumber || group.groupNumber);
      };
      const earlierLectureGroup = lectureGroupNumberFor(earlier);
      const laterLectureGroup = lectureGroupNumberFor(later);
      if (
        (earlier.type === "LECTURE" || later.type === "LECTURE") &&
        earlier.type !== later.type &&
        (earlier.major === later.major || !earlier.major || !later.major) &&
        ((earlier.type === "LECTURE" && earlierLectureGroup === laterLectureGroup) ||
          (later.type === "LECTURE" && laterLectureGroup === earlierLectureGroup))
      ) {
        clashes.push(
          `${earlierLabel} clashes with ${laterLabel}: the lecture overlaps a tutorial/lab slot for the same lecture group.`
        );
        continue;
      }

      // Different logical sections may run in parallel; room clashes are
      // still rejected above.
    }
  }

  return clashes;
};

const logicalGroups = (groups, type) => {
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

const findGroupStructureErrors = (groups, course, eligibleGroups = []) => {
  if (!course) return [];

  const errors = [];
  const lectures = logicalGroups(groups, "LECTURE");
  const tutorialParents = new Map();
  const tutorialNumbersByMajor = new Map();

  if (Number(course.lectureHours || 0) > 0) {
    const expectedLectureGroups = new Map();
    eligibleGroups.forEach((group) => {
      const number = toStudyGroupNumber(group.studyGroup);
      if (group.major && number !== null) {
        expectedLectureGroups.set(majorGroupKey(group.major, number), {
          major: group.major,
          number,
        });
      }
    });

    expectedLectureGroups.forEach(({ major, number }, key) => {
      if (!lectures.has(key)) {
        errors.push(
          `${major} study group ${number} needs Lecture group ${number}.`
        );
      }
    });
    lectures.forEach((rows, key) => {
      if (!expectedLectureGroups.has(key)) {
        errors.push(
          `${groupLabel(rows[0])} must match a listed major and study group number.`
        );
      }
    });
  }

  groups.forEach((group) => {
    if (!group.major) errors.push(`${groupLabel(group)} must have a major assigned.`);
  });

  groups
    .filter((group) => group.type === "TUTORIAL")
    .forEach((group) => {
      const tutorialNumber = Number(group.groupNumber);
      const parent = Number(group.lectureGroupNumber);
      const parentKey = majorGroupKey(group.major, parent);
      if (!lectures.has(parentKey)) {
        errors.push(`${groupLabel(group)} must belong to an existing ${group.major} lecture group.`);
      }
      const tutorialKey = majorGroupKey(group.major, tutorialNumber);
      const previousParent = tutorialParents.get(tutorialKey);
      if (previousParent !== undefined && previousParent !== parentKey) {
        errors.push(
          `${group.major} Tutorial group ${tutorialNumber} cannot be reused under another lecture group.`
        );
      }
      tutorialParents.set(tutorialKey, parentKey);
      if (!tutorialNumbersByMajor.has(group.major)) {
        tutorialNumbersByMajor.set(group.major, new Set());
      }
      tutorialNumbersByMajor.get(group.major).add(tutorialNumber);
    });

  tutorialNumbersByMajor.forEach((numbers, major) => {
    [...numbers]
      .sort((first, second) => first - second)
      .forEach((number, index) => {
        if (number !== index + 1) {
        errors.push(`${major} tutorial numbers must be sequential from 1; the next available number is ${index + 1}.`);
        }
      });
  });

  ["LECTURE", "TUTORIAL", "LAB"].forEach((type) => {
    const rowsByGroup = logicalGroups(groups, type);
    const hours = course[`${type.toLowerCase()}Hours`] || 0;
    const requiredSlots =
      type === "LECTURE"
        ? Math.ceil(hours / HOURS_PER_GROUP)
        : Math.round(hours / HOURS_PER_GROUP);

    if (requiredSlots === 0) {
      if (rowsByGroup.size > 0) {
        errors.push(`${course.code} has no ${type.toLowerCase()} hours, so it cannot contain ${type.toLowerCase()} groups.`);
      }
      return;
    }

    if (rowsByGroup.size === 0) {
      errors.push(`${course.code} needs at least one ${type.toLowerCase()} group.`);
      return;
    }

    rowsByGroup.forEach((rows) => {
      const label = groupLabel(rows[0]);
      if (rows.length !== requiredSlots) {
        errors.push(`${label} needs ${requiredSlots} slot(s), but has ${rows.length}.`);
      }
      if (rows.filter((row) => row.frequency === "BIWEEKLY").length > 1) {
        errors.push(`${label} may have at most one biweekly slot.`);
      }
      if (type !== "LECTURE" && rows.some((row) => row.frequency === "BIWEEKLY")) {
        errors.push(`${type === "LAB" ? "Labs" : "Tutorials"} must be weekly; a ${type.toLowerCase()} slot cannot be biweekly.`);
      }
      if (type === "LECTURE") {
        const expectedBiweekly = hours % HOURS_PER_GROUP === 1 ? 1 : 0;
        const actualBiweekly = rows.filter((row) => row.frequency === "BIWEEKLY").length;
        if (actualBiweekly !== expectedBiweekly) {
          errors.push(
            `${course.code} ${label} needs ${expectedBiweekly} biweekly slot(s), but has ${actualBiweekly}.`
          );
        }
      }

      const capacities = new Set(rows.map((row) => Number(row.maximumCapacity)));
      if (capacities.size > 1) {
        errors.push(`${label} must keep the same maximum capacity for every repeated slot.`);
      }
    });
  });

  const tutorialCapacityByLecture = new Map();
  groups
    .filter((group) => group.type === "TUTORIAL")
    .forEach((group) => {
      const lectureKey = majorGroupKey(group.major, group.lectureGroupNumber);
      if (!tutorialCapacityByLecture.has(lectureKey)) {
        tutorialCapacityByLecture.set(lectureKey, new Map());
      }
      const tutorialGroups = tutorialCapacityByLecture.get(lectureKey);
      const tutorialKey = logicalGroupKey(group);
      if (!tutorialGroups.has(tutorialKey)) {
        tutorialGroups.set(tutorialKey, Number(group.maximumCapacity) || 0);
      }
    });

  if (Number(course.tutorialHours || 0) > 0) {
    lectures.forEach((lectureRows, lectureKey) => {
      const tutorialGroups = tutorialCapacityByLecture.get(lectureKey);
      if (!tutorialGroups?.size) {
        errors.push(
          `${groupLabel(lectureRows[0])} needs tutorial group capacity matching its lecture capacity.`
        );
        return;
      }

      const lectureCapacity = Number(lectureRows[0]?.maximumCapacity) || 0;
      const tutorialCapacity = [...tutorialGroups.values()].reduce(
        (sum, value) => sum + value,
        0
      );
      if (tutorialCapacity !== lectureCapacity) {
        errors.push(
          `${groupLabel(lectureRows[0])} capacity ${lectureCapacity} must equal its tutorial group capacity ${tutorialCapacity}.`
        );
      }
    });
  }

  if (Number(course.tutorialHours || 0) > 0 && Number(course.labHours || 0) > 0) {
    const tutorialGroups = logicalGroups(groups, "TUTORIAL");
    const labGroups = logicalGroups(groups, "LAB");
    tutorialGroups.forEach((tutorialRows, key) => {
      const labRows = labGroups.get(key);
      const tutorial = tutorialRows[0];
      if (!labRows) {
        errors.push(
          `${groupLabel(tutorial)} is missing its matching lab group.`
        );
        return;
      }

      const tutorialCapacity = Number(tutorial.maximumCapacity) || 0;
      const labCapacity = Number(labRows[0].maximumCapacity) || 0;
      if (tutorialCapacity !== labCapacity) {
        errors.push(
          `${groupLabel(tutorial)} capacity ${tutorialCapacity} must equal its matching lab group capacity ${labCapacity}.`
        );
      }
    });
    labGroups.forEach((labRows, key) => {
      if (!tutorialGroups.has(key)) {
        errors.push(
          `${groupLabel(labRows[0])} is missing its matching tutorial group.`
        );
      }
    });
  }

  return [...new Set(errors)];
};

const SEASON_ORDER = ["WINTER", "SPRING", "SUMMER"];

// "2025/2026" -> 2026: the last calendar year an academic year runs into.
const academicYearEnd = (academicYear) =>
  Math.max(0, ...(String(academicYear).match(/\d{4}/g) || []).map(Number));

// A course runs in the seasons the catalogue lists for it, and every course can
// also run in summer. Terms from academic years that ended before the current
// calendar year are hidden.
const termsForCourse = (terms, course) => {
  if (!course) return [];

  const seasons = course.offeringSeasons || [];
  const currentYear = new Date().getFullYear();

  return terms
    .filter(
      (term) =>
        (term.season === "SUMMER" || seasons.length === 0 || seasons.includes(term.season)) &&
        academicYearEnd(term.academicYear) >= currentYear
    )
    .sort(
      (a, b) =>
        academicYearEnd(a.academicYear) - academicYearEnd(b.academicYear) ||
        SEASON_ORDER.indexOf(a.season) - SEASON_ORDER.indexOf(b.season)
    );
};

const inferFormGroupMajor = (group, offering) => {
  if (group.major) return group.major;

  let candidates;
  if (group.type === "LECTURE") {
    candidates = offering.eligibleGroups
      .filter((eligible) => toStudyGroupNumber(eligible.studyGroup) === Number(group.groupNumber))
      .map((eligible) => eligible.major);
  } else if (group.type === "TUTORIAL") {
    candidates = offering.groups
      .filter(
        (candidate) =>
          candidate.type === "LECTURE" &&
          Number(candidate.groupNumber) === Number(group.lectureGroupNumber) &&
          candidate.major
      )
      .map((candidate) => candidate.major);
  } else {
    candidates = offering.groups
      .filter(
        (candidate) =>
          candidate.type === "TUTORIAL" &&
          Number(candidate.groupNumber) === Number(group.groupNumber) &&
          candidate.major
      )
      .map((candidate) => candidate.major);
  }

  const uniqueMajors = [...new Set(candidates)];
  if (uniqueMajors.length === 1) return uniqueMajors[0];
  const eligibleMajors = [...new Set(offering.eligibleGroups.map((eligible) => eligible.major))];
  return eligibleMajors.length === 1 ? eligibleMajors[0] : "";
};

const synchronizeLabCapacities = (groups) => {
  const tutorialCapacities = new Map();
  groups
    .filter((group) => group.type === "TUTORIAL")
    .forEach((group) => {
      const key = logicalGroupKey(group);
      if (!tutorialCapacities.has(key)) {
        tutorialCapacities.set(key, group.maximumCapacity);
      }
    });

  return groups.map((group) =>
    group.type === "LAB" && tutorialCapacities.has(logicalGroupKey(group))
      ? { ...group, maximumCapacity: tutorialCapacities.get(logicalGroupKey(group)) }
      : group
  );
};

const fromOffering = (offering) => ({
  course: offering.course,
  academicTerm: offering.academicTerm,
  courseDetailsLabel: offering.courseDetails
    ? `${offering.courseDetails.code} — ${offering.courseDetails.name}`
    : "",
  academicTermLabel: offering.academicTermDetails
    ? `${offering.academicTermDetails.academicYear} · ${statusLabel(offering.academicTermDetails.season)}`
    : "",
  publicationStatus: offering.publicationStatus,
  instructors: offering.instructors.length
    ? offering.instructors.map((instructor) => ({ ...instructor }))
    : [emptyInstructor],
  eligibleGroups: offering.eligibleGroups.length
    ? offering.eligibleGroups.map((group) => ({ ...group }))
    : [emptyEligibleGroup],
  groups: synchronizeLabCapacities(offering.groups.map((group) => ({
    id: group.id,
    type: group.type,
    major: inferFormGroupMajor(group, offering),
    frequency: group.frequency || "WEEKLY",
    groupNumber: String(group.groupNumber),
    lectureGroupNumber:
      group.type === "TUTORIAL" && group.lectureGroupNumber !== null
        ? String(group.lectureGroupNumber || "")
        : "",
    day: group.day,
    startTime: group.startTime,
    endTime: group.endTime,
    room: group.room,
    maximumCapacity: String(group.maximumCapacity),
    assignedStudentCount: String(group.assignedStudentCount),
  }))),
});

export default function CourseOfferingFormPage({ modal = false, onCreated, onCancel }) {
  const { offeringId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isEdit = Boolean(offeringId) && offeringId !== "new";

  const [form, setForm] = useState({
    course: "",
    academicTerm: "",
    courseDetailsLabel: "",
    academicTermLabel: "",
    publicationStatus: "DRAFT",
    instructors: [emptyInstructor],
    eligibleGroups: [emptyEligibleGroup],
    groups: [],
  });
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [message, setMessage] = useState("");
  const [feedbackType, setFeedbackType] = useState("error");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [referenceLoading, setReferenceLoading] = useState(true);

  useEffect(() => {
    const requestConfig = { timeout: COURSE_OFFERING_REQUEST_TIMEOUT_MS };
    const courseRequest = listCatalogueCourses(undefined, requestConfig)
      .then((response) => setCourses(response.data.courses))
      .catch((error) => {
        setCourses([]);
        setMessage(
          getCourseOfferingErrorMessage(error, "Unable to load catalogue courses.")
        );
      });
    const termRequest = listAcademicTerms(undefined, requestConfig)
      .then((response) => setTerms(response.data.terms))
      .catch((error) => {
        setTerms([]);
        setMessage(
          getCourseOfferingErrorMessage(error, "Unable to load academic terms.")
        );
      });
    Promise.all([courseRequest, termRequest]).finally(() => setReferenceLoading(false));
  }, []);

  // Only runs for an existing offering. setState is confined to the async
  // callbacks, so React does not see a synchronous state update in the effect.
  useEffect(() => {
    if (!isEdit) return undefined;

    let cancelled = false;

    getCourseOffering(offeringId)
      .then((response) => {
        if (!cancelled) setForm(fromOffering(response.data.offering));
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(
            getCourseOfferingErrorMessage(error, "Unable to load this course offering.")
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isEdit, offeringId]);

  const selectedCourse = courses.find((course) => course.id === form.course);
  const availableTerms = termsForCourse(terms, selectedCourse);
  const actualSets = form.groups.reduce((counts, group) => {
    if (group.type) {
      const groupKey = `${group.type}:${logicalGroupKey(group)}`;
      if (!counts[group.type].has(groupKey)) counts[group.type].add(groupKey);
    }
    return counts;
  }, { LECTURE: new Set(), TUTORIAL: new Set(), LAB: new Set() });
  const actualGroupCounts = Object.fromEntries(
    Object.entries(actualSets).map(([type, values]) => [type, values.size])
  );
  const slotRequirements = requiredSlotCounts(selectedCourse);
  const actual = actualGroupCounts;
  const required = actualGroupCounts;
  const structureErrors = [
    ...findEligibleGroupErrors(form.eligibleGroups, selectedCourse),
    ...findGroupStructureErrors(form.groups, selectedCourse, form.eligibleGroups),
  ];
  const curriculumComplete =
    Boolean(selectedCourse) &&
    structureErrors.length === 0;

  const slotClashes = findSlotClashes(form.groups);
  const invalidTimeRanges = form.groups.filter(
    (group) =>
      group.startTime &&
      group.endTime &&
      toMinutes(group.startTime) !== null &&
      toMinutes(group.endTime) !== null &&
      toMinutes(group.endTime) <= toMinutes(group.startTime)
  );
  const submitErrors = [
    ...findOfferingFieldErrors(form, selectedCourse, terms),
    ...invalidTimeRanges.map(
      (group) =>
        `${groupLabel(group)} must end after it starts (${group.day} ${formatTime(group.startTime)}-${formatTime(group.endTime)}).`
    ),
    ...slotClashes,
    ...structureErrors,
  ];

  const updateField = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));

 
  const handleCourseChange = (courseId) => {
    const course = courses.find((item) => item.id === courseId);
    const validTermIds = termsForCourse(terms, course).map((term) => term.id);
    setForm((current) => ({
      ...current,
      course: courseId,
      // A term chosen for the previous course may not be valid for this one.
      academicTerm: validTermIds.includes(current.academicTerm) ? current.academicTerm : "",
      groups: isEdit
        ? current.groups
        : syncLectureSlots([], current.eligibleGroups, course),
    }));
  };

  const handleAddSlot = (type, parentLecture = null) => {
    const requiredSlotsForGroup = slotRequirements[type] || 0;
    if (requiredSlotsForGroup === 0 || type === "LECTURE") return;
    if (type === "LAB" && Number(selectedCourse?.tutorialHours || 0) > 0) return;

    setForm((current) => {
      if (type === "TUTORIAL") {
        const major = parentLecture?.major;
        const lectureNumber = Number(parentLecture?.groupNumber);
        const lecture = current.groups.find(
          (group) =>
            group.type === "LECTURE" &&
            group.major === major &&
            Number(group.groupNumber) === lectureNumber
        );
        if (!lecture || !major || !Number.isInteger(lectureNumber)) return current;
        return {
          ...current,
          groups: appendTutorialAndLabRows({
            groups: current.groups,
            parentLecture: lecture,
            requiredTutorialSlots: requiredSlotsForGroup,
            requiredLabSlots: requiredSlotCounts(selectedCourse).LAB,
            emptyGroup,
          }),
        };
      }

      const major =
        current.groups.find((group) => group.type === "LECTURE")?.major ||
        current.eligibleGroups[0]?.major ||
        "CS";
      const groupNumber = String(
        firstAvailableNumber(
          current.groups
            .filter((group) => group.type === "LAB" && group.major === major)
            .map((group) => group.groupNumber)
        )
      );
      return {
        ...current,
        groups: [
          ...current.groups,
          {
            ...emptyGroup,
            type,
            major,
            groupNumber,
            frequency: "WEEKLY",
          },
        ],
      };
    });
  };

  const handleAddEligibleGroup = () => {
    setForm((current) => {
      const major = current.eligibleGroups[0]?.major || "CS";
      const newEligibleGroup = {
        major,
        semester: current.eligibleGroups.find((group) => group.major === major)?.semester || "",
        studyGroup: String(
          firstAvailableNumber(
            current.eligibleGroups
              .filter((group) => group.major === major)
              .map((group) => toStudyGroupNumber(group.studyGroup))
          )
        ),
      };
      const eligibleGroups = [...current.eligibleGroups, newEligibleGroup];
      return {
        ...current,
        eligibleGroups,
        groups: syncLectureSlots(current.groups, eligibleGroups, selectedCourse),
      };
    });
  };

  const handleUpdateEligibleGroup = (index, field, value) => {
    setForm((current) => {
      const eligibleGroups = current.eligibleGroups.map((group, rowIndex) =>
        rowIndex === index ? { ...group, [field]: value } : group
      );
      return {
        ...current,
        eligibleGroups,
        groups: syncLectureSlots(current.groups, eligibleGroups, selectedCourse),
      };
    });
  };

  const handleRemoveEligibleGroup = (index) => {
    setForm((current) => {
      const eligibleGroups = current.eligibleGroups.filter((_, rowIndex) => rowIndex !== index);
      return {
        ...current,
        eligibleGroups,
        groups: syncLectureSlots(current.groups, eligibleGroups, selectedCourse),
      };
    });
  };

  const handleGroupFieldChange = (index, field, value) => {
    setForm((current) => {
      const target = current.groups[index];
      if (!target) return current;

      if (field === "major" && target.type === "LECTURE" && !target.major) {
        const groups = current.groups.map((group) =>
          group.type === "LECTURE" &&
          !group.major &&
          Number(group.groupNumber) === Number(target.groupNumber)
            ? { ...group, major: value }
            : group
        );
        return {
          ...current,
          groups: syncLectureSlots(groups, current.eligibleGroups, selectedCourse),
        };
      }

      if (field === "maximumCapacity" && target.type === "LECTURE") {
        return {
          ...current,
          groups: current.groups.map((group) =>
            group.type === "LECTURE" &&
            group.major === target.major &&
            Number(group.groupNumber) === Number(target.groupNumber)
              ? { ...group, maximumCapacity: value }
              : group
          ),
        };
      }

      if (field === "maximumCapacity" && target.type === "TUTORIAL") {
        return {
          ...current,
          groups: updateTutorialAndLabCapacity(current.groups, target, value),
        };
      }

      if (field === "major" && target.type === "TUTORIAL") {
        const oldKey = logicalGroupKey(target);
        const groupNumber = String(
          firstAvailableNumber(
            current.groups
              .filter((group) => group.type === "TUTORIAL" && logicalGroupKey(group) !== oldKey && group.major === value)
              .map((group) => group.groupNumber)
          )
        );
        const parent = current.groups.find(
          (group) => group.type === "LECTURE" && group.major === value
        );
        const groups = current.groups.map((group) =>
          group.type === "TUTORIAL" && logicalGroupKey(group) === oldKey
            ? {
                ...group,
                major: value,
                groupNumber,
                lectureGroupNumber: String(parent?.groupNumber || ""),
              }
            : group
        );
        return { ...current, groups };
      }

      if (field === "lectureGroupNumber" && target.type === "TUTORIAL") {
        const key = logicalGroupKey(target);
        return {
          ...current,
          groups: current.groups.map((group) =>
            group.type === "TUTORIAL" && logicalGroupKey(group) === key
              ? { ...group, lectureGroupNumber: value }
              : group
          ),
        };
      }

      if (field === "startTime") {
        const approvedPair = SLOT_TIME_PAIRS.find((slot) => slot.start === value);
        return {
          ...current,
          groups: current.groups.map((group, rowIndex) =>
            rowIndex === index
              ? { ...group, startTime: value, endTime: approvedPair?.end || "" }
              : group
          ),
        };
      }

      if (field === "major" && target.type === "LAB") {
        const key = logicalGroupKey(target);
        return {
          ...current,
          groups: current.groups.map((group) =>
            group.type === "LAB" && logicalGroupKey(group) === key
              ? { ...group, major: value }
              : group
          ),
        };
      }

      return {
        ...current,
        groups: current.groups.map((group, rowIndex) =>
          rowIndex === index ? { ...group, [field]: value } : group
        ),
      };
    });
  };

  const updateRow = (collection, index, field, value) =>
    setForm((current) => ({
      ...current,
      [collection]: current[collection].map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: value } : row
      ),
    }));

  const addRow = (collection, row) =>
    setForm((current) => ({
      ...current,
      [collection]: [...current[collection], { ...row }],
    }));

  const removeRow = (collection, index) =>
    setForm((current) => ({
      ...current,
      [collection]: current[collection].filter((_, rowIndex) => rowIndex !== index),
    }));

  const removeGroupSlot = (index) =>
    setForm((current) => {
      const target = current.groups[index];
      if (!target) return current;

      const key = logicalGroupKey(target);
      let groups = current.groups.filter((_, rowIndex) => rowIndex !== index);
      if (
        target.type === "TUTORIAL" &&
        Number(selectedCourse?.labHours || 0) > 0 &&
        !groups.some(
          (group) => group.type === "TUTORIAL" && logicalGroupKey(group) === key
        )
      ) {
        groups = groups.filter(
          (group) => group.type !== "LAB" || logicalGroupKey(group) !== key
        );
      }

      return { ...current, groups };
    });

  const buildPayload = () => ({
    course: form.course,
    academicTerm: form.academicTerm,
    publicationStatus: form.publicationStatus,
    instructors: form.instructors
      .filter((instructor) => instructor.fullName.trim() || instructor.email.trim())
      .map((instructor) => ({
        fullName: instructor.fullName.trim(),
        email: instructor.email.trim(),
        role: instructor.role || "DOCTOR",
      })),
    eligibleGroups: form.eligibleGroups
      .filter((group) => group.semester || group.studyGroup.trim())
      .map((group) => ({
        major: group.major,
        semester: toNumber(group.semester),
        studyGroup: group.studyGroup.trim(),
      })),
    groups: form.groups
      .filter((group) => group.type && group.room.trim())
      .map((group) => ({
        type: group.type,
        major: group.major,
        frequency: group.frequency || "WEEKLY",
        groupNumber: toNumber(group.groupNumber),
        ...(group.type === "TUTORIAL"
          ? { lectureGroupNumber: toNumber(group.lectureGroupNumber) }
          : {}),
        day: group.day,
        startTime: group.startTime,
        endTime: group.endTime,
        room: group.room.trim(),
        maximumCapacity: toNumber(group.maximumCapacity),
      })),
  });

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving || submitErrors.length > 0) return;
    const invalidFieldErrors = getInvalidFieldErrors(event.currentTarget);
    if (invalidFieldErrors.length > 0) {
      setFeedbackType("error");
      setMessage(`Please fix these fields before saving: ${invalidFieldErrors.join(" ")}`);
      event.currentTarget.querySelector(":invalid")?.focus();
      return;
    }

    const liveClashes = findSlotClashes(form.groups);
    const badRanges = form.groups.filter(
      (group) =>
        group.startTime &&
        group.endTime &&
        toMinutes(group.startTime) !== null &&
        toMinutes(group.endTime) !== null &&
        toMinutes(group.endTime) <= toMinutes(group.startTime)
    );
    if (badRanges.length > 0) {
      setFeedbackType("error");
      setMessage(
        `Each slot must end after it starts. Please fix ${badRanges.length} slot(s) before saving.`
      );
      return;
    }
    if (liveClashes.length > 0) {
      setFeedbackType("error");
      setMessage(
        `These timings clash and cannot be saved: ${liveClashes.join(" ")}`
      );
      return;
    }
    if (structureErrors.length > 0) {
      setFeedbackType("error");
      setMessage(`Please fix the offering structure before saving: ${structureErrors.join(" ")}`);
      return;
    }
    setMessage("");
    setSaving(true);
    try {
      if (isEdit) {
        // Course and term are fixed for the life of an offering, so they are
        // left out of the update payload entirely.
        const changes = { ...buildPayload() };
        delete changes.course;
        delete changes.academicTerm;
        await updateCourseOffering(offeringId, changes);
        operationToast.success({ title: "Course offering updated", description: "The offering changes were saved." });
        navigate("/admin/course-offerings", {
          replace: true,
          state: location.state?.courseOfferingList
            ? { courseOfferingList: location.state.courseOfferingList }
            : { academicTerm: form.academicTerm },
        });
      } else {
        const response = await createCourseOffering(buildPayload());
        operationToast.success({ title: "Course offering created", description: "The new offering is ready to review." });
        if (modal) {
          onCreated?.(response.data.offering);
          return;
        }
        navigate("/admin/course-offerings", {
          replace: true,
          state: {
            academicTerm: response.data.offering.academicTerm,
          },
        });
        return;
      }
    } catch (error) {
      setFeedbackType("error");
      setMessage(
        getCourseOfferingErrorMessage(error, "Unable to save the course offering.")
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading || referenceLoading) {
    return (
      <AdminPageShell eyebrow="COURSE OFFERING" title="Loading offering...">
        <ContentSkeleton variant="form" fields={4} label="Loading course offering, catalogue courses and academic terms..." />
      </AdminPageShell>
    );
  }

  return (
    <AdminPageShell
      eyebrow={isEdit ? "EDIT OFFERING" : "NEW OFFERING"}
      title={isEdit ? "Edit course offering." : "New course offering."}
      description="A course offering delivers one catalogue course in one academic term, with its assigned instructors, eligible major / semester groups and every lecture, tutorial and lab slot."
      actions={
        modal ? (
          <button className="ghost-button action-button" type="button" onClick={onCancel}>
            Close
          </button>
        ) : null
      }
    >
      {message ? (
        <p
          className={`feedback feedback-${feedbackType}`}
          role={feedbackType === "error" ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}

      <form
        className="offering-form"
        noValidate
        onSubmit={handleSubmit}
        onChange={() => {
          if (message) setMessage("");
        }}
      >
        <section className="admin-panel">
          <h3 className="panel-title">Offering</h3>
          <div className="form-grid">
            <div>
              <label htmlFor="course">Catalogue course <span className="required-marker">*</span></label>
              {isEdit ? (
                <p className="static-value">
                  {form.courseDetailsLabel || "Course cannot be changed after creation."}
                </p>
              ) : (
                <select
                  id="course"
                  value={form.course}
                  onChange={(event) => handleCourseChange(event.target.value)}
                  required
                >
                  <option value="">Select a course</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} — {course.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="academicTerm">Academic term <span className="required-marker">*</span></label>
              {isEdit ? (
                <p className="static-value">{form.academicTermLabel}</p>
              ) : (
                <>
                  <select
                    id="academicTerm"
                    value={form.academicTerm}
                    onChange={(event) => updateField("academicTerm", event.target.value)}
                    disabled={!selectedCourse}
                    required
                  >
                    <option value="">
                      {!selectedCourse
                        ? "Select a course first"
                        : availableTerms.length === 0
                          ? "No valid academic term for this course"
                          : "Select an academic term"}
                    </option>
                    {availableTerms.map((term) => (
                      <option key={term.id} value={term.id}>
                        {term.academicYear} · {statusLabel(term.season)}
                      </option>
                    ))}
                  </select>
                  {selectedCourse ? (
                    <p className="field-hint">
                      {selectedCourse.code} runs in{" "}
                      {[...new Set([...(selectedCourse.offeringSeasons || []), "SUMMER"])]
                        .sort((a, b) => SEASON_ORDER.indexOf(a) - SEASON_ORDER.indexOf(b))
                        .map(statusLabel)
                        .join(", ")}
                      .
                    </p>
                  ) : null}
                </>
              )}
            </div>

            <div>
              <label htmlFor="publicationStatus">Publication status</label>
              <select
                id="publicationStatus"
                value={form.publicationStatus}
                onChange={(event) => updateField("publicationStatus", event.target.value)}
              >
                {PUBLICATION_STATUSES.map((status) => (
                  <option key={status} value={status}>{statusLabel(status)}</option>
                ))}
              </select>
              <p className="field-hint">Only a published offering can be scheduled.</p>
            </div>
          </div>
        </section>

        <InstructorsSection
          instructors={form.instructors}
          onChange={(index, field, value) => updateRow("instructors", index, field, value)}
          onAdd={() => addRow("instructors", emptyInstructor)}
          onRemove={(index) => removeRow("instructors", index)}
        />

        <EligibleGroupsSection
          eligibleGroups={form.eligibleGroups}
          onChange={handleUpdateEligibleGroup}
          onAdd={handleAddEligibleGroup}
          onRemove={handleRemoveEligibleGroup}
        />

        <section className="admin-panel">
          {selectedCourse ? (
            <div className="curriculum-note">
              <strong>Catalogue slot requirements:</strong>{" "}
              {slotRequirements.LECTURE} lecture slot(s) per lecture group
              {slotRequirements.TUTORIAL > 0 ? ` / ${slotRequirements.TUTORIAL} tutorial slot(s) per tutorial group` : ""}
              {slotRequirements.LAB > 0 ? ` / ${slotRequirements.LAB} lab slot(s) per lab group` : ""}.
              {selectedCourse.lectureHours % HOURS_PER_GROUP === 1
                ? " One lecture slot must be biweekly; the remaining lecture slot(s) are weekly."
                : " Lecture slots are weekly unless the catalogue requirement indicates otherwise."}
              {slotRequirements.TUTORIAL > 0 && slotRequirements.LAB > 0
                ? " Every tutorial group must have a matching lab number and the same maximum capacity."
                : ""}
            </div>
          ) : null}
          <div className="panel-header">
            <h3 className="panel-title">Lecture, tutorial and lab slots</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {selectedCourse && selectedCourse.tutorialHours > 0
                ? [...logicalGroups(form.groups, "LECTURE").values()].map((rows) => {
                    const lecture = rows[0];
                    return (
                      <button
                        className="ghost-button action-text-button"
                        type="button"
                        key={logicalGroupKey(lecture)}
                        onClick={() => handleAddSlot("TUTORIAL", lecture)}
                      >
                        Add tutorial for {groupLabel(lecture)}
                      </button>
                    );
                  })
                : null}
              {selectedCourse && selectedCourse.labHours > 0 && !selectedCourse.tutorialHours ? (
                <button className="ghost-button action-text-button" type="button" onClick={() => handleAddSlot("LAB")}>
                  Add lab slot
                </button>
              ) : null}
            </div>
          </div>

          <p className={`curriculum-note${curriculumComplete ? "" : " is-incomplete"}`}>
            <strong>Group structure</strong>
            {actualGroupCounts.LECTURE} lecture group(s) / {actualGroupCounts.TUTORIAL} tutorial group(s) / {actualGroupCounts.LAB} lab group(s).
            {curriculumComplete
              ? " The added groups are valid."
              : " Fix the listed structure issues before publishing."}
            <span style={{ display: "none" }}>
            {actual.LECTURE}/{required.LECTURE} lecture · {actual.TUTORIAL}/
            {required.TUTORIAL} tutorial · {actual.LAB}/{required.LAB} lab
            {curriculumComplete
              ? " — complete."
              : " — a published offering must match these counts."}
            </span>
          </p>

          {invalidTimeRanges.length > 0 ? (
            <p className="feedback feedback-error" role="alert">
              Each slot must end after it starts. Please fix {invalidTimeRanges.length}{" "}
              slot(s):{" "}
              {invalidTimeRanges
                .map(
                  (group) =>
                    `${groupLabel(group)} (${group.day} ${formatTime(group.startTime)}-${formatTime(group.endTime)})`
                )
                .join("; ")}
              .
            </p>
          ) : null}

          {slotClashes.length > 0 ? (
            <div className="feedback feedback-error" role="alert">
              <strong>
                These timings clash and cannot be saved ({slotClashes.length}):
              </strong>
              <ul>
                {slotClashes.map((clash, clashIndex) => (
                  <li key={clashIndex}>{clash}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="field-hint">
            Lecture groups are generated for each eligible major and study group, with lecture numbers locked to the study group number. Add tutorials from their lecture group button; the lecture link is fixed and tutorial numbers run sequentially within each major. When the course has labs, each tutorial automatically gets a matching lab group with the same number and locked capacity. Tutorial capacities must still add up to the parent lecture capacity.
          </p>

          {structureErrors.length > 0 ? (
            <div className="feedback feedback-error" role="alert">
              <strong>Offering structure:</strong>
              <ul>
                {structureErrors.map((error, errorIndex) => (
                  <li key={errorIndex}>{error}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {form.groups.length === 0 ? (
            <p className="admin-hint">
              {selectedCourse
                ? "Select eligible study groups to generate their lecture slots, then add tutorial and lab groups as needed."
                : "Select a course, then explicitly add the lecture, tutorial and lab slots."}
            </p>
          ) : null}

          {form.groups.map((group, index) => {
            const maximumCapacity = Number(group.maximumCapacity) || 0;
            const assignedStudentCount = Number(group.assignedStudentCount) || 0;
            const pairedTutorial =
              group.type === "LAB" &&
              Number(selectedCourse?.tutorialHours || 0) > 0 &&
              form.groups.find(
                (candidate) =>
                  candidate.type === "TUTORIAL" &&
                  logicalGroupKey(candidate) === logicalGroupKey(group)
              );
            const hasPairedTutorial = Boolean(pairedTutorial);
            const majorIsLocked =
              group.type === "LECTURE" ||
              group.type === "TUTORIAL" ||
              hasPairedTutorial;

            return (
              <fieldset className="slot-row" key={group.id || `new-${index}`}>
                <legend>Slot {index + 1}</legend>
                <div className="form-grid">
                  <div>
                    <label htmlFor={`group-type-${index}`}>Type</label>
                    <select
                      id={`group-type-${index}`}
                      value={group.type}
                      onChange={(event) => handleGroupFieldChange(index, "type", event.target.value)}
                      disabled
                    >
                      {COMPONENT_TYPES.map((type) => (
                        <option key={type} value={type}>{statusLabel(type)}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`group-major-${index}`}>Major <span className="required-marker">*</span></label>
                    {majorIsLocked && group.major ? (
                      <input id={`group-major-${index}`} value={group.major} disabled />
                    ) : (
                      <select
                        id={`group-major-${index}`}
                        value={group.major}
                        onChange={(event) => handleGroupFieldChange(index, "major", event.target.value)}
                        required
                      >
                        <option value="">Select major</option>
                        {MAJORS.filter((major) =>
                          form.eligibleGroups.some(
                            (eligible) =>
                              eligible.major === major &&
                              (group.type !== "LECTURE" ||
                                toStudyGroupNumber(eligible.studyGroup) === Number(group.groupNumber))
                          )
                        ).map((major) => <option key={major} value={major}>{major}</option>)}
                      </select>
                    )}
                  </div>

                  <div>
                    <label htmlFor={`group-number-${index}`}>
                      {group.type === "LECTURE" ? "Lecture number" : group.type === "TUTORIAL" ? "Tutorial number" : "Lab number"} <span className="required-marker">*</span>
                    </label>
                    <input
                      id={`group-number-${index}`}
                      type="number"
                      min="1"
                      value={group.groupNumber}
                      onChange={(event) => handleGroupFieldChange(index, "groupNumber", event.target.value)}
                      disabled={
                        group.type === "LECTURE" ||
                        group.type === "TUTORIAL" ||
                        hasPairedTutorial
                      }
                      required
                    />
                  </div>

                  {group.type === "TUTORIAL" ? (
                    <div>
                      <label htmlFor={`lecture-parent-${index}`}>Lecture group <span className="required-marker">*</span></label>
                      <select
                        id={`lecture-parent-${index}`}
                        value={group.lectureGroupNumber}
                        disabled
                        required
                      >
                        <option value="">Select lecture group</option>
                        {[...logicalGroups(form.groups, "LECTURE").values()]
                          .map((rows) => rows[0])
                          .filter((lecture) => lecture.major === group.major)
                          .sort((a, b) => Number(a.groupNumber) - Number(b.groupNumber))
                          .map((lecture) => (
                            <option key={logicalGroupKey(lecture)} value={lecture.groupNumber}>
                              {groupLabel(lecture)}
                            </option>
                          ))}
                      </select>
                      <p className="field-hint">Locked to this tutorial's lecture group.</p>
                    </div>
                  ) : null}

                  {group.type === "LECTURE" ? (
                    <div>
                      <label htmlFor={`group-frequency-${index}`}>Frequency</label>
                      <select
                        id={`group-frequency-${index}`}
                        value={group.frequency || "WEEKLY"}
                        onChange={(event) => handleGroupFieldChange(index, "frequency", event.target.value)}
                      >
                        <option value="WEEKLY">Weekly</option>
                        <option value="BIWEEKLY">Biweekly</option>
                      </select>
                      <p className="field-hint">A lecture group may have weekly slots or one biweekly slot.</p>
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor={`group-day-${index}`}>Day <span className="required-marker">*</span></label>
                    <select
                      id={`group-day-${index}`}
                      value={group.day}
                      onChange={(event) => handleGroupFieldChange(index, "day", event.target.value)}
                    >
                      {DAYS.map((day) => (
                        <option key={day} value={day}>{statusLabel(day)}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`group-start-${index}`}>Start time <span className="required-marker">*</span></label>
                    <select
                      id={`group-start-${index}`}
                      value={group.startTime}
                      onChange={(event) => handleGroupFieldChange(index, "startTime", event.target.value)}
                      required
                    >
                      <option value="">Select start time</option>
                      {SLOT_TIME_PAIRS.map((slot) => (
                        <option key={slot.start} value={slot.start}>{formatTime(slot.start)}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`group-end-${index}`}>End time <span className="required-marker">*</span></label>
                    <select
                      id={`group-end-${index}`}
                      value={group.endTime}
                      onChange={(event) => handleGroupFieldChange(index, "endTime", event.target.value)}
                      required
                    >
                      <option value="">Select end time</option>
                      {SLOT_TIME_PAIRS
                        .filter((slot) => !group.startTime || slot.start === group.startTime)
                        .map((slot) => (
                          <option key={slot.end} value={slot.end}>{formatTime(slot.end)}</option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`group-room-${index}`}>Room <span className="required-marker">*</span></label>
                    <input
                      id={`group-room-${index}`}
                      value={group.room}
                      onChange={(event) => handleGroupFieldChange(index, "room", event.target.value)}
                      pattern={roomPatternForType(group.type).source}
                      title={roomHintForType(group.type)}
                      placeholder={group.type === "LECTURE" ? "H15" : "c5.101"}
                      required
                    />
                    <p className="field-hint">{roomHintForType(group.type)}</p>
                  </div>

                  <div>
                    <label htmlFor={`group-max-${index}`}>Maximum capacity <span className="required-marker">*</span></label>
                    <input
                      id={`group-max-${index}`}
                      type="number"
                      min="0"
                      value={group.maximumCapacity}
                      onChange={(event) => handleGroupFieldChange(index, "maximumCapacity", event.target.value)}
                      readOnly={hasPairedTutorial}
                      required
                    />
                    {hasPairedTutorial ? (
                      <p className="field-hint">
                        Locked to {groupLabel(pairedTutorial)} maximum capacity.
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label htmlFor={`group-assigned-${index}`}>Assigned students</label>
                    <input
                      id={`group-assigned-${index}`}
                      type="number"
                      value={assignedStudentCount}
                      readOnly
                    />
                    <p className="field-hint">
                      Updated when students are assigned to this course. Remaining capacity: {Math.max(0, maximumCapacity - assignedStudentCount)}
                    </p>
                  </div>
                </div>

                {hasPairedTutorial ? (
                  <p className="field-hint">
                    This lab is linked to {groupLabel(pairedTutorial)}. Remove its tutorial group to remove the lab.
                  </p>
                ) : (
                  <button
                    className="ghost-button danger-button action-text-button"
                    type="button"
                    onClick={() => removeGroupSlot(index)}
                  >
                    Remove slot
                  </button>
                )}
              </fieldset>
            );
          })}
        </section>

        {submitErrors.length > 0 ? (
          <div className="feedback feedback-error" role="alert" id="offering-save-errors">
            <strong>Complete all required fields and slots, and resolve the validation issues below to enable {isEdit ? "Save" : "Create"}.</strong>
            <ul>
              {submitErrors.map((error, index) => (
                <li key={`${index}-${error}`}>{error}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <button
          className={(`primary-button${saving ? " loading-button" : ""}`) + " action-text-button"}
          type="submit"
          disabled={saving || submitErrors.length > 0}
          aria-describedby={submitErrors.length > 0 ? "offering-save-errors" : undefined}
        >
          {saving
            ? "Saving..."
            : isEdit
              ? "Save course offering"
              : "Create course offering"}
          <span aria-hidden="true">→</span>
        </button>
      </form>
    </AdminPageShell>
  );
}

function InstructorsSection({ instructors, onChange, onAdd, onRemove }) {
  return (
    <section className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Assigned instructors</h3>
        <button className="ghost-button action-text-button" type="button" onClick={onAdd}>Add instructor</button>
      </div>

      {instructors.map((instructor, index) => (
        <div className="inline-row" key={index}>
          <div>
            <label htmlFor={`instructor-name-${index}`}>Full name <span className="required-marker">*</span></label>
            <input
              id={`instructor-name-${index}`}
              value={instructor.fullName}
              onChange={(event) => onChange(index, "fullName", event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor={`instructor-email-${index}`}>GUC email <span className="required-marker">*</span></label>
            <input
              id={`instructor-email-${index}`}
              type="email"
              value={instructor.email}
              onChange={(event) => onChange(index, "email", event.target.value)}
              placeholder="name@guc.edu.eg"
              required
            />
          </div>
          <div>
            <label htmlFor={`instructor-role-${index}`}>Instructor type <span className="required-marker">*</span></label>
            <select
              id={`instructor-role-${index}`}
              value={instructor.role || "DOCTOR"}
              onChange={(event) => onChange(index, "role", event.target.value)}
            >
              <option value="DOCTOR">Doctor</option>
              <option value="TA">TA</option>
            </select>
          </div>
          <button
            className="ghost-button danger-button action-text-button"
            type="button"
            onClick={() => onRemove(index)}
            disabled={instructors.length === 1}
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}

function EligibleGroupsSection({ eligibleGroups, onChange, onAdd, onRemove }) {
  return (
    <section className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Eligible major and semester groups</h3>
        <button className="ghost-button action-text-button" type="button" onClick={onAdd}>Add group</button>
      </div>

      {eligibleGroups.map((group, index) => (
        <div className="inline-row" key={index}>
          <div>
            <label htmlFor={`eligible-major-${index}`}>Major <span className="required-marker">*</span></label>
            <select
              id={`eligible-major-${index}`}
              value={group.major}
              onChange={(event) => onChange(index, "major", event.target.value)}
            >
              {MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`eligible-semester-${index}`}>Semester <span className="required-marker">*</span></label>
            <input
              id={`eligible-semester-${index}`}
              type="number"
              min="1"
              max="10"
              value={group.semester}
              onChange={(event) => onChange(index, "semester", event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor={`eligible-study-group-${index}`}>Study group <span className="required-marker">*</span></label>
            <input
              id={`eligible-study-group-${index}`}
              value={group.studyGroup}
              onChange={(event) => onChange(index, "studyGroup", event.target.value)}
              required
            />
          </div>
          <button
            className="ghost-button danger-button action-text-button"
            type="button"
            onClick={() => onRemove(index)}
            disabled={eligibleGroups.length === 1}
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}
