import assert from "node:assert/strict";
import {
  buildTemplatePayload,
  componentRequired,
  displayGroupOptions,
  findTemplateClashes,
  getOfferingId,
  isOfferingEligible,
  mapTemplateEntries,
  templateGroupOptions,
  validateTemplateForm,
} from "./src/pages/standardScheduleTemplateFormLogic.js";

const form = {
  academicTerm: "term-123",
  major: "CS",
  semester: 7,
  groupNumber: 1,
  publicationStatus: "PUBLISHED",
};

const offeringOne = {
  _id: "offering-one",
  course: { code: "CS101", name: "Foundations", creditHours: 4, lectureHours: 2, tutorialHours: 0, labHours: 0 },
  eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "01" }],
  groups: [
    { type: "LECTURE", major: "CS", groupNumber: 1, day: "MONDAY", startTime: "09:00", endTime: "10:00", room: "A1" },
    { type: "LECTURE", major: "CS", groupNumber: 1, frequency: "BIWEEKLY", day: "WEDNESDAY", startTime: "09:00", endTime: "10:00", room: "A1" },
  ],
};
const offeringTwo = {
  _id: "offering-two",
  course: { code: "CS102", name: "Algorithms", creditHours: 4, lectureHours: 2, tutorialHours: 0, labHours: 0 },
  eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
  groups: [
    { type: "LECTURE", major: "CS", groupNumber: 1, day: "MONDAY", startTime: "09:30", endTime: "10:30", room: "A2" },
  ],
};

assert.equal(getOfferingId(offeringOne), "offering-one");
assert.equal(isOfferingEligible(offeringOne, form), true);
assert.equal(isOfferingEligible(offeringOne, { ...form, major: "DMET" }), false);
assert.equal(displayGroupOptions(offeringOne.groups).length, 1, "Repeated slot rows share one group selector option");
assert.equal(componentRequired({ courseDetails: { code: "CS101" }, curriculum: { requiredSlotCounts: { LECTURE: 1, TUTORIAL: 0, LAB: 0 } } }, "LECTURE"), true);
assert.equal(componentRequired({ courseDetails: { code: "CS101" }, curriculum: { requiredSlotCounts: { LECTURE: 0, TUTORIAL: 0, LAB: 0 } } }, "LECTURE"), false);
const tutorialLabOffering = {
  courseDetails: { code: "CS103" },
  curriculum: { requiredSlotCounts: { LECTURE: 1, TUTORIAL: 1, LAB: 1 } },
  groups: [
    { type: "TUTORIAL", major: "CS", groupNumber: 8, lectureGroupNumber: 1, day: "TUESDAY", startTime: "09:00", endTime: "10:00", room: "T1" },
    { type: "LAB", major: "CS", groupNumber: 8, day: "WEDNESDAY", startTime: "09:00", endTime: "10:00", room: "L1" },
  ],
};
assert.equal(templateGroupOptions(tutorialLabOffering, "LAB", "CS", 1, { tutorialGroupNumber: 8 })[0].groupNumber, 8, "Lab selection follows tutorial number even when list data omits course hour fields");

const savedCourse = { code: "CS101", name: "Foundations", creditHours: 4, lectureHours: 2 };
const mappedExisting = mapTemplateEntries([{
  course: savedCourse,
  courseOffering: { _id: "offering-one", course: "catalogue-course-id", groups: offeringOne.groups, eligibleGroups: offeringOne.eligibleGroups },
  lectureGroupNumber: 1,
}])[0];
assert.equal(mappedExisting.courseCode, "CS101");
assert.equal(componentRequired(mappedExisting.offering, "LECTURE"), true, "Edit form retains populated catalogue requirements");

const entries = [
  { courseOfferingId: "offering-one", offering: offeringOne, courseCode: "CS101", creditHours: 4, lectureGroupNumber: 1 },
  { courseOfferingId: "offering-two", offering: offeringTwo, courseCode: "CS102", creditHours: 4, lectureGroupNumber: 1 },
];
const payload = buildTemplatePayload(form, entries);
assert.equal(payload.groupNumber, 1);
assert.equal("studyGroup" in payload, false, "The API receives one canonical study-group field");
assert.equal(payload.courses[0].courseOffering, "offering-one");
assert.equal("course" in payload.courses[0], false);
assert.equal("creditHours" in payload.courses[0], false, "Credit hours are derived on the server");
assert.equal(validateTemplateForm(form, entries), "");
assert.match(findTemplateClashes(entries, "CS")[0], /CS101.*CS102.*MONDAY/);
assert.match(
  validateTemplateForm(form, [{ ...entries[0], lectureGroupNumber: 2 }]),
  /lecture group must match study group 1/i
);

console.log("PASS template create/edit form uses offering IDs and one canonical study group");
console.log("PASS template form scopes eligibility and locks the lecture group number");
console.log("PASS template form aggregates repeated slot rows and detects timetable clashes");
