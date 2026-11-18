import { formatTime } from "../utils/timeFormat.js";
const idOf = (value) => {
  if (value && typeof value === "object") {
    return value.id || value._id || "";
  }
  return value || "";
};

export const getOfferingId = (offering) => idOf(offering);

export const getOfferingCourse = (offering) => {
  if (!offering) return {};
  if (offering.course && typeof offering.course === "object" && offering.course.code) {
    return offering.course;
  }
  return offering.courseDetails || {};
};

export const componentRequired = (offering, type) => {
  const field = type.toLowerCase() + "Hours";
  const course = getOfferingCourse(offering);
  if (course[field] !== undefined && course[field] !== null) {
    return Number(course[field]) > 0;
  }
  const requiredSlots = offering?.curriculum?.requiredSlotCounts?.[type];
  return Number(requiredSlots || 0) > 0;
};

export const groupNumberFrom = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 999 ? number : null;
};

export const mapTemplateEntries = (entries = []) =>
  entries.map((entry) => {
    const offering = entry.courseOffering && typeof entry.courseOffering === "object"
      ? entry.courseOffering
      : null;
    const offeringCourse = getOfferingCourse(offering);
    const course = offeringCourse.code ? offeringCourse : entry.course || {};
    const resolvedOffering = offering
      ? { ...offering, courseDetails: offering.courseDetails || course }
      : null;
    return {
      courseOfferingId: String(idOf(entry.courseOffering)),
      offering: resolvedOffering,
      courseCode: course.code || "",
      courseName: course.name || "",
      creditHours: Number(entry.creditHours ?? course.creditHours ?? 0),
      lectureGroupNumber: entry.lectureGroupNumber ?? "",
      tutorialGroupNumber: entry.tutorialGroupNumber ?? "",
      labGroupNumber: entry.labGroupNumber ?? "",
    };
  });

export const buildTemplatePayload = (form, selectedEntries) => {
  const groupNumber = groupNumberFrom(form.groupNumber);
  return {
    name: String(form.name || "").trim() || undefined,
    academicTerm: String(form.academicTerm || ""),
    major: String(form.major || "").trim().toUpperCase(),
    semester: Number(form.semester),
    groupNumber,
    publicationStatus: String(form.publicationStatus || "DRAFT").toUpperCase(),
    courses: selectedEntries.map((entry) => ({
      courseOffering: String(entry.courseOfferingId),
      lectureGroupNumber: groupNumberFrom(entry.lectureGroupNumber) || undefined,
      tutorialGroupNumber: groupNumberFrom(entry.tutorialGroupNumber) || undefined,
      labGroupNumber: groupNumberFrom(entry.labGroupNumber) || undefined,
    })),
  };
};

export const groupOptions = (groups = []) => {
  const byNumber = new Map();
  groups.forEach((group) => {
    const number = groupNumberFrom(group.groupNumber);
    if (!number) return;
    if (!byNumber.has(number)) byNumber.set(number, []);
    byNumber.get(number).push(group);
  });

  return [...byNumber.entries()]
    .sort(([first], [second]) => first - second)
    .map(([groupNumber, rows]) => ({ groupNumber, rows }));
};

const normalizeMajor = (value) => String(value || "").trim().toUpperCase();

export const isOfferingEligible = (offering, form) => {
  const selectedGroup = groupNumberFrom(form.groupNumber);
  return (offering?.eligibleGroups || []).some((eligible) =>
    normalizeMajor(eligible.major) === normalizeMajor(form.major) &&
    Number(eligible.semester) === Number(form.semester) &&
    groupNumberFrom(eligible.studyGroup) === selectedGroup
  );
};

export const groupsFor = (
  offering,
  type,
  major,
  { lectureGroupNumber, tutorialGroupNumber } = {}
) => {
  const selectedMajor = normalizeMajor(major);
  return (offering?.groups || []).filter((group) => {
    if (group.type !== type) return false;
    if (group.major && normalizeMajor(group.major) !== selectedMajor) return false;
    if (
      type === "LECTURE" &&
      groupNumberFrom(group.groupNumber) !== groupNumberFrom(lectureGroupNumber)
    ) {
      return false;
    }
    if (
      type === "TUTORIAL" &&
      lectureGroupNumber &&
      groupNumberFrom(group.lectureGroupNumber) !== groupNumberFrom(lectureGroupNumber)
    ) {
      return false;
    }
    if (
      type === "LAB" &&
      tutorialGroupNumber &&
      groupNumberFrom(group.groupNumber) !== groupNumberFrom(tutorialGroupNumber)
    ) {
      return false;
    }
    return true;
  });
};

export const displayGroupOptions = (groups) =>
  groupOptions(groups).map(({ groupNumber, rows }) => ({
    groupNumber,
    label: rows
      .map((row) => {
        const frequency = row.frequency === "BIWEEKLY" ? " (biweekly)" : "";
        return row.day + " " + formatTime(row.startTime) + "–" + formatTime(row.endTime) + " · " + row.room + frequency;
      })
      .join(" / "),
  }));

export const templateGroupOptions = (offering, type, major, studyGroupNumber, selected = {}) => {
  const lectureGroupNumber = type === "LECTURE"
    ? studyGroupNumber
    : selected.lectureGroupNumber;
  const tutorialGroupNumber = type === "LAB" && !componentRequired(offering, "TUTORIAL")
    ? studyGroupNumber
    : selected.tutorialGroupNumber;
  return displayGroupOptions(
    groupsFor(offering, type, major, { lectureGroupNumber, tutorialGroupNumber })
  );
};

const timeInMinutes = (value) => {
  const match = String(value || "").match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

export const findTemplateClashes = (selectedEntries, major) => {
  const slots = [];
  selectedEntries.forEach((entry) => {
    const offering = entry.offering;
    if (!offering) return;
    [
      ["LECTURE", entry.lectureGroupNumber],
      ["TUTORIAL", entry.tutorialGroupNumber],
      ["LAB", entry.labGroupNumber],
    ].forEach(([type, selectedNumber]) => {
      if (!selectedNumber) return;
      const matches = groupsFor(offering, type, major, {
        lectureGroupNumber: entry.lectureGroupNumber,
        tutorialGroupNumber: entry.tutorialGroupNumber,
      }).filter((group) => groupNumberFrom(group.groupNumber) === groupNumberFrom(selectedNumber));
      matches.forEach((group) => {
        slots.push({
          code: entry.courseCode || getOfferingCourse(offering).code || "Course",
          type,
          number: group.groupNumber,
          day: String(group.day || "").toUpperCase(),
          start: timeInMinutes(group.startTime),
          end: timeInMinutes(group.endTime),
          startTime: group.startTime,
          endTime: group.endTime,
        });
      });
    });
  });

  const clashes = [];
  for (let first = 0; first < slots.length; first += 1) {
    for (let second = first + 1; second < slots.length; second += 1) {
      const left = slots[first];
      const right = slots[second];
      if (
        left.day === right.day &&
        left.start !== null &&
        left.end !== null &&
        right.start !== null &&
        right.end !== null &&
        left.start < right.end &&
        right.start < left.end
      ) {
        clashes.push(
          left.code + " " + left.type + " group " + left.number + " overlaps with " +
          right.code + " " + right.type + " group " + right.number + " on " + left.day +
          " (" + formatTime(left.startTime) + "–" + formatTime(left.endTime) + " and " + formatTime(right.startTime) + "–" + formatTime(right.endTime) + ")"
        );
      }
    }
  }
  return clashes;
};

export const validateTemplateForm = (form, selectedEntries) => {
  if (!form.academicTerm) return "Select an academic term.";
  if (!["CS", "DMET"].includes(normalizeMajor(form.major))) return "Select a valid major.";
  if (!Number.isInteger(Number(form.semester)) || Number(form.semester) < 1 || Number(form.semester) > 10) {
    return "Select a semester from 1 to 10.";
  }
  const groupNumber = groupNumberFrom(form.groupNumber);
  if (!groupNumber) return "Enter a study group number from 1 to 999.";
  if (!["DRAFT", "PUBLISHED"].includes(String(form.publicationStatus).toUpperCase())) {
    return "Select Draft or Published.";
  }
  if (String(form.publicationStatus).toUpperCase() === "PUBLISHED" && selectedEntries.length === 0) {
    return "A published standard schedule template must include at least one course offering.";
  }

  const seenOfferings = new Set();
  for (const entry of selectedEntries) {
    if (!entry.courseOfferingId) return "A selected course offering is missing its offering ID. Remove it and select it again.";
    if (seenOfferings.has(String(entry.courseOfferingId))) return "The same course offering is selected more than once.";
    seenOfferings.add(String(entry.courseOfferingId));
    if (!entry.offering) return "Offering " + entry.courseOfferingId + " is no longer available. Remove it or reload its course offering.";
    const offeringTermId = idOf(entry.offering.academicTerm);
    if (offeringTermId && String(offeringTermId) !== String(form.academicTerm)) {
      return (entry.courseCode || "This course") + " belongs to a different academic term. Select its offering for the chosen term.";
    }
    if (entry.offering.publicationStatus && entry.offering.publicationStatus !== "PUBLISHED") {
      return (entry.courseCode || "This course") + " offering is no longer published.";
    }

    const selectedLecture = groupNumberFrom(entry.lectureGroupNumber);
    const selectedTutorial = groupNumberFrom(entry.tutorialGroupNumber);
    const selectedLab = groupNumberFrom(entry.labGroupNumber);
    if (componentRequired(entry.offering, "LECTURE") && !selectedLecture) {
      return (entry.courseCode || "This course") + " needs a lecture group.";
    }
    if (selectedLecture && selectedLecture !== groupNumber) {
      return (entry.courseCode || "This course") + " lecture group must match study group " + groupNumber + ".";
    }
    if (componentRequired(entry.offering, "TUTORIAL") && !selectedTutorial) {
      return (entry.courseCode || "This course") + " needs a tutorial group.";
    }
    if (componentRequired(entry.offering, "LAB") && !selectedLab) {
      return (entry.courseCode || "This course") + " needs a lab group.";
    }

    const lectureOptions = displayGroupOptions(
      groupsFor(entry.offering, "LECTURE", form.major, { lectureGroupNumber: groupNumber })
    );
    const tutorialOptions = displayGroupOptions(
      groupsFor(entry.offering, "TUTORIAL", form.major, { lectureGroupNumber: selectedLecture })
    );
    const labOptions = displayGroupOptions(
      groupsFor(entry.offering, "LAB", form.major, {
        tutorialGroupNumber: selectedTutorial || (!componentRequired(entry.offering, "TUTORIAL") ? groupNumber : null),
      })
    );
    if (selectedLecture && !lectureOptions.some((option) => option.groupNumber === selectedLecture)) {
      return (entry.courseCode || "This course") + " does not have lecture group " + selectedLecture + " for study group " + groupNumber + ".";
    }
    if (selectedTutorial && !tutorialOptions.some((option) => option.groupNumber === selectedTutorial)) {
      return (entry.courseCode || "This course") + " tutorial group " + selectedTutorial + " does not belong to the selected lecture group.";
    }
    if (selectedTutorial && !selectedLecture) {
      return (entry.courseCode || "This course") + " needs a lecture group before a tutorial group can be selected.";
    }
    if (selectedLab && !labOptions.some((option) => option.groupNumber === selectedLab)) {
      return (entry.courseCode || "This course") + " lab group must match the selected tutorial group.";
    }
    if (!componentRequired(entry.offering, "LECTURE") && selectedLecture) return (entry.courseCode || "This course") + " has no lecture hours.";
    if (!componentRequired(entry.offering, "TUTORIAL") && selectedTutorial) return (entry.courseCode || "This course") + " has no tutorial hours.";
    if (!componentRequired(entry.offering, "LAB") && selectedLab) return (entry.courseCode || "This course") + " has no lab hours.";

    if (!isOfferingEligible(entry.offering, form)) {
      return (entry.courseCode || "This course") + " is not eligible for this major, semester, and study group.";
    }
  }

  return "";
};
