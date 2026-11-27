import { COMPONENT_TYPES, DAYS, MAJORS, PUBLICATION_STATUSES, SLOT_TIME_PAIRS, roomPatternForType } from "./courseOfferingConstants";

const integerInRange = (value, min, max) => String(value ?? "").trim() !== "" && Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max;

// Field-level checks supplement the form's existing curriculum/clash checks.
// Evaluate state directly so every edit immediately updates Save, including
// generated and locked slot fields which native HTML validation skips.
export function findOfferingFieldErrors(form, course, terms) {
  const errors = [];
  if (!course) errors.push("Select a catalogue course.");
  const term = terms.find((item) => item.id === form.academicTerm);
  if (!term) errors.push("Select an academic term.");
  else if (term.season !== "SUMMER" && course?.offeringSeasons?.length && !course.offeringSeasons.includes(term.season)) errors.push("Select a term in which this course is offered.");
  if (!PUBLICATION_STATUSES.includes(form.publicationStatus)) errors.push("Select a valid publication status.");
  if (!form.instructors.length || form.instructors.length > 10) errors.push("Assign between 1 and 10 instructors.");
  const emails = new Set();
  form.instructors.forEach((instructor, index) => {
    const label = `Instructor ${index + 1}`;
    const name = instructor.fullName.trim();
    const email = instructor.email.trim().toLowerCase();
    if (name.length < 2 || name.length > 120) errors.push(`${label}: enter a full name between 2 and 120 characters.`);
    const localPart = email.split("@")[0];
    if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@guc\.edu\.eg$/i.test(email) || localPart.length > 64 || localPart.startsWith(".") || localPart.endsWith(".") || localPart.includes("..")) errors.push(`${label}: enter a valid GUC staff email address.`);
    if (email && emails.has(email)) errors.push(`${label}: this email is already assigned.`);
    emails.add(email);
    if (!["DOCTOR", "TA"].includes(instructor.role || "DOCTOR")) errors.push(`${label}: select Doctor or TA.`);
  });
  if (!form.eligibleGroups.length || form.eligibleGroups.length > 40) errors.push("Provide between 1 and 40 eligible groups.");
  form.eligibleGroups.forEach((group, index) => {
    const label = `Eligible group ${index + 1}`;
    if (!MAJORS.includes(group.major)) errors.push(`${label}: select a major.`);
    if (!integerInRange(group.semester, 1, 10)) errors.push(`${label}: enter a semester from 1 to 10.`);
    const studyGroup = group.studyGroup.trim();
    if (!studyGroup || studyGroup.length > 40) errors.push(`${label}: enter a study group of at most 40 characters.`);
    if (course?.majors?.length) {
      if (!course.majors.includes(group.major)) errors.push(`${label}: this course is not offered to ${group.major}.`);
      const semester = course.majorSemesters?.find((item) => item.major === group.major)?.semester || course.recommendedSemester;
      if (term?.season !== "SUMMER" && semester && Number(group.semester) !== Number(semester)) errors.push(`${label}: use semester ${semester} for ${group.major}.`);
    }
  });
  if (form.groups.length > 200) errors.push("An offering may contain at most 200 slots.");
  if (form.publicationStatus === "PUBLISHED" && !form.groups.length) errors.push("Add the required slots before publishing.");
  form.groups.forEach((group, index) => {
    const label = `Slot ${index + 1}`;
    if (!COMPONENT_TYPES.includes(group.type)) errors.push(`${label}: select a valid type.`);
    if (!["WEEKLY", "BIWEEKLY"].includes(group.frequency || "WEEKLY")) errors.push(`${label}: select a valid frequency.`);
    if (!MAJORS.includes(group.major)) errors.push(`${label}: select a major.`);
    if (!integerInRange(group.groupNumber, 1, 999)) errors.push(`${label}: enter a group number from 1 to 999.`);
    if (group.type === "TUTORIAL" && !integerInRange(group.lectureGroupNumber, 1, 999)) errors.push(`${label}: select its lecture group.`);
    if (!DAYS.includes(group.day)) errors.push(`${label}: select a day.`);
    if (!SLOT_TIME_PAIRS.some((pair) => pair.start === group.startTime && pair.end === group.endTime)) errors.push(`${label}: select an approved start and end time.`);
    if (!roomPatternForType(group.type).test(group.room.trim())) errors.push(`${label}: enter a valid ${group.type === "LECTURE" ? "hall (H1–H20)" : "teaching room (for example, c5.101)"}.`);
    if (!integerInRange(group.maximumCapacity, 0, 5000)) errors.push(`${label}: enter a whole-number maximum capacity from 0 to 5000.`);
    else if (Number(group.maximumCapacity) < Number(group.assignedStudentCount || 0)) errors.push(`${label}: capacity cannot be below its assigned student count.`);
  });
  return errors;
}
