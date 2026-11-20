#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const { SLOT_TIME_PAIRS } = require("../../src/constants/slotTimes");
const {
  assertGroupsAreValid,
  buildCurriculumWarnings,
  getCourseOfferingById,
} = require("../../src/services/courseOfferingService");
const { validateCreateOffering } = require("../../src/validators/courseOfferingValidator");
const {
  validateStandardScheduleTemplateData,
} = require("../../src/validators/standardScheduleValidator");

const course = {
  code: "TEST101",
  lectureHours: 4,
  tutorialHours: 2,
  labHours: 0,
};

const eligibleGroups = [
  { major: "CS", semester: 7, studyGroup: "1" },
  { major: "CS", semester: 7, studyGroup: "2" },
  { major: "DMET", semester: 7, studyGroup: "1" },
];

let slotIndex = 0;
const slotDays = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const slot = (type, major, groupNumber, maximumCapacity, lectureGroupNumber) => {
  const index = slotIndex;
  slotIndex += 1;
  const time = SLOT_TIME_PAIRS[index % SLOT_TIME_PAIRS.length];
  return {
    type,
    major,
    groupNumber,
    ...(type === "TUTORIAL" ? { lectureGroupNumber } : {}),
    frequency: "WEEKLY",
    day: slotDays[Math.floor(index / SLOT_TIME_PAIRS.length) % slotDays.length],
    startTime: time.start,
    endTime: time.end,
    room: type === "LECTURE" ? `H${index % 20 + 1}` : `c2.1${String(index % 10 + 1).padStart(2, "0")}`,
    maximumCapacity,
    assignedStudentCount: 0,
  };
};

const groups = [
  slot("LECTURE", "CS", 1, 100),
  slot("LECTURE", "CS", 1, 100),
  slot("LECTURE", "CS", 2, 80),
  slot("LECTURE", "CS", 2, 80),
  slot("LECTURE", "DMET", 1, 100),
  slot("LECTURE", "DMET", 1, 100),
  slot("TUTORIAL", "CS", 1, 40, 1),
  slot("TUTORIAL", "CS", 2, 60, 1),
  slot("TUTORIAL", "CS", 3, 80, 2),
  slot("TUTORIAL", "DMET", 1, 100, 1),
];

const validationResult = (middleware, body) => {
  let statusCode = 200;
  let payload;
  let nextCalled = false;
  const req = { body };
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      payload = value;
      return this;
    },
  };
  middleware(req, res, () => {
    nextCalled = true;
  });
  return { statusCode, payload, nextCalled, req };
};

const baseOfferingPayload = {
  course: "000000000000000000000001",
  academicTerm: "000000000000000000000002",
  instructors: [{ fullName: "Dr Test", email: "test@guc.edu.eg", role: "DOCTOR" }],
  publicationStatus: "DRAFT",
  eligibleGroups: [
    { major: "CS", semester: 7, studyGroup: "1" },
    { major: "DMET", semester: 7, studyGroup: "1" },
  ],
  groups: [
    slot("LECTURE", "CS", 1, 100),
    slot("LECTURE", "DMET", 1, 100),
  ],
};

const checks = [];
const check = (name, fn) => {
  fn();
  checks.push(name);
  console.log(`PASS ${name}`);
};

const runCapacitySummaryCheck = async () => {
  const CourseOffering = require("../../src/models/CourseOffering");
  const originalFindById = CourseOffering.findById;
  const offeringId = "000000000000000000000044";
  const termId = "000000000000000000000055";
  const capacityCourse = {
    ...course,
    _id: "000000000000000000000066",
    lectureHours: 4,
    tutorialHours: 0,
    labHours: 0,
    creditHours: 4,
    majors: ["CS", "DMET"],
    offeringSeasons: [],
  };
  const capacityOffering = {
    _id: offeringId,
    course: capacityCourse,
    academicTerm: { _id: termId, academicYear: "2026/2027", season: "SPRING" },
    instructors: [],
    eligibleGroups: [
      { major: "CS", semester: 7, studyGroup: "1" },
      { major: "DMET", semester: 7, studyGroup: "1" },
    ],
    publicationStatus: "DRAFT",
    groups: [
      { ...slot("LECTURE", "CS", 1, 100), assignedStudentCount: 20 },
      { ...slot("LECTURE", "CS", 1, 100), assignedStudentCount: 20 },
      { ...slot("LECTURE", "DMET", 1, 100), assignedStudentCount: 10 },
      { ...slot("LECTURE", "DMET", 1, 100), assignedStudentCount: 10 },
    ],
  };

  CourseOffering.findById = () => ({
    populate() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(capacityOffering).then(resolve, reject);
    },
  });

  try {
    const mapped = await getCourseOfferingById(offeringId);
    assert.equal(mapped.totalCapacity, 200);
    assert.equal(mapped.totalAssignedStudents, 30);
    assert.equal(mapped.totalRemainingCapacity, 170);
    checks.push("repeated lecture meetings count once per cohort in offering capacity totals");
    console.log("PASS repeated lecture meetings count once per cohort in offering capacity totals");
  } finally {
    CourseOffering.findById = originalFindById;
  }
};

const runAssignedCountChecks = async () => {
  const { synchronizeOfferingAssignedCounts } = require("../../src/services/standardScheduleService");
  const CourseOffering = require("../../src/models/CourseOffering");
  const Schedule = require("../../src/models/Schedule");
  const Student = require("../../src/models/Student");
  const originals = {
    offeringFind: CourseOffering.find,
    scheduleFind: Schedule.find,
    studentFind: Student.find,
  };
  const offeringId = "test-offering";
  const termId = "test-term";
  const studentId = (number) => `student-${String(number).padStart(3, "0")}`;
  const makeQuery = (value) => ({
    session() {
      return this;
    },
    select() {
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  });
  const groups = [
    { type: "LECTURE", major: "CS", groupNumber: 1, maximumCapacity: 100, assignedStudentCount: 0 },
    { type: "LECTURE", major: "CS", groupNumber: 1, maximumCapacity: 100, assignedStudentCount: 0 },
    { type: "TUTORIAL", major: "CS", groupNumber: 1, lectureGroupNumber: 1, maximumCapacity: 100, assignedStudentCount: 0 },
    { type: "LECTURE", major: "CS", groupNumber: 2, maximumCapacity: 100, assignedStudentCount: 0 },
    { type: "TUTORIAL", major: "CS", groupNumber: 2, lectureGroupNumber: 2, maximumCapacity: 100, assignedStudentCount: 0 },
    { type: "LECTURE", major: "DMET", groupNumber: 1, maximumCapacity: 5, assignedStudentCount: 0 },
    { type: "TUTORIAL", major: "DMET", groupNumber: 1, lectureGroupNumber: 1, maximumCapacity: 5, assignedStudentCount: 0 },
  ];
  const offering = {
    _id: offeringId,
    groups,
    async save() {},
  };
  const makeSchedule = (id, major) => ({
    student: id,
    entries: [
      {
        courseOffering: offeringId,
        lectureGroupNumber: 1,
        tutorialGroupNumber: 1,
      },
    ],
    major,
  });
  const scheduleRows = Array.from({ length: 99 }, (_, index) =>
    makeSchedule(studentId(index + 1), "CS")
  );
  scheduleRows.push(
    ...Array.from({ length: 4 }, (_, index) => makeSchedule(`dmet-${index + 1}`, "DMET"))
  );
  let studentRows = [
    ...scheduleRows.map((schedule) => ({ _id: schedule.student, major: schedule.major })),
    { _id: studentId(100), major: "CS" },
    { _id: studentId(101), major: "CS" },
  ];
  CourseOffering.find = () => makeQuery([offering]);
  Schedule.find = () => makeQuery(scheduleRows);
  Student.find = () => makeQuery(studentRows);

  try {
    await synchronizeOfferingAssignedCounts({
      academicTermId: termId,
      offeringIds: [offeringId],
      session: {},
      replacement: {
        studentId: studentId(100),
        major: "CS",
        entries: [{ courseOffering: offeringId, lectureGroupNumber: 1, tutorialGroupNumber: 1 }],
      },
    });
    assert.equal(groups[0].assignedStudentCount, 100);
    assert.equal(groups[1].assignedStudentCount, 100);
    assert.equal(groups[2].assignedStudentCount, 100);
    assert.equal(groups[3].assignedStudentCount, 0);
    assert.equal(groups[4].assignedStudentCount, 0);
    assert.equal(groups[5].assignedStudentCount, 4);
    assert.equal(groups[6].assignedStudentCount, 4);
    checks.push("processed course assignments update repeated lecture and tutorial counts by major");
    console.log("PASS processed course assignments update repeated lecture and tutorial counts by major");

    scheduleRows.push(makeSchedule(studentId(100), "CS"));
    studentRows = [
      ...studentRows,
      { _id: studentId(100), major: "CS" },
    ];
    await assert.rejects(
      synchronizeOfferingAssignedCounts({
        academicTermId: termId,
        offeringIds: [offeringId],
        session: {},
        replacement: {
          studentId: studentId(101),
          major: "CS",
          entries: [{ courseOffering: offeringId, lectureGroupNumber: 1, tutorialGroupNumber: 1 }],
        },
      }),
      (error) => error.statusCode === 409 && /full/i.test(error.message)
    );
    checks.push("course assignments cannot exceed the major group capacity");
    console.log("PASS course assignments cannot exceed the major group capacity");

    await synchronizeOfferingAssignedCounts({
      academicTermId: termId,
      offeringIds: [offeringId],
      session: {},
      replacement: {
        studentId: studentId(100),
        major: "CS",
        entries: [{ courseOffering: offeringId, lectureGroupNumber: 2, tutorialGroupNumber: 2 }],
      },
    });
    assert.equal(groups[0].assignedStudentCount, 99);
    assert.equal(groups[1].assignedStudentCount, 99);
    assert.equal(groups[2].assignedStudentCount, 99);
    assert.equal(groups[3].assignedStudentCount, 1);
    assert.equal(groups[4].assignedStudentCount, 1);
    checks.push("reassignment moves a student from the old lecture and tutorial group counts");
    console.log("PASS reassignment moves a student from the old lecture and tutorial group counts");
  } finally {
    CourseOffering.find = originals.offeringFind;
    Schedule.find = originals.scheduleFind;
    Student.find = originals.studentFind;
  }
};

check("lecture and tutorial rows are grouped by major and capacity is counted once per lecture cohort", () => {
  assert.deepEqual(buildCurriculumWarnings(course, groups, eligibleGroups), []);
  assert.doesNotThrow(() => assertGroupsAreValid(groups));
});

check("same tutorial number can be reused by a different major", () => {
  assert.ok(groups.some((group) => group.type === "TUTORIAL" && group.major === "CS" && group.groupNumber === 1));
  assert.ok(groups.some((group) => group.type === "TUTORIAL" && group.major === "DMET" && group.groupNumber === 1));
  assert.doesNotThrow(() => assertGroupsAreValid(groups));
});

check("same-major tutorial number cannot be assigned to two lecture groups", () => {
  const duplicate = [...groups, slot("TUTORIAL", "CS", 1, 40, 2)];
  assert.throws(() => assertGroupsAreValid(duplicate), /cannot belong to more than one lecture group/i);
});

check("tutorial numbers must be sequential within each major", () => {
  const gap = groups.filter(
    (group) => !(group.type === "TUTORIAL" && group.major === "CS" && group.groupNumber === 2)
  );
  assert.throws(() => assertGroupsAreValid(gap), /sequentially from 1/i);
});

check("repeated lecture meetings must have the same maximum capacity", () => {
  const changed = groups.map((group, index) =>
    index === 1 ? { ...group, maximumCapacity: 99 } : group
  );
  assert.throws(() => assertGroupsAreValid(changed), /same maximum capacity/i);
});

check("distinct tutorial capacities must exactly equal their lecture capacity", () => {
  const changed = groups.map((group) =>
    group.type === "TUTORIAL" && group.major === "CS" && group.groupNumber === 2
      ? { ...group, maximumCapacity: 59 }
      : group
  );
  assert.ok(
    buildCurriculumWarnings(course, changed, eligibleGroups).some((warning) =>
      /CS Lecture group 1 capacity 100 must equal its distinct tutorial group capacity 99/i.test(warning)
    )
  );
});

check("each tutorial group must have a lab group with the same capacity", () => {
  const courseWithLabs = { ...course, labHours: 2 };
  const pairedGroups = [
    ...groups,
    slot("LAB", "CS", 1, 40),
    slot("LAB", "CS", 2, 60),
    slot("LAB", "CS", 3, 80),
    slot("LAB", "DMET", 1, 100),
  ];
  assert.deepEqual(
    buildCurriculumWarnings(courseWithLabs, pairedGroups, eligibleGroups),
    []
  );

  const mismatchedCapacity = pairedGroups.map((group) =>
    group.type === "LAB" && group.major === "CS" && group.groupNumber === 2
      ? { ...group, maximumCapacity: 59 }
      : group
  );
  assert.ok(
    buildCurriculumWarnings(courseWithLabs, mismatchedCapacity, eligibleGroups).some(
      (warning) => /CS TUTORIAL group 2 capacity 60 must equal its matching lab group capacity 59/i.test(warning)
    )
  );

  const missingLab = pairedGroups.filter(
    (group) => !(group.type === "LAB" && group.major === "DMET")
  );
  assert.ok(
    buildCurriculumWarnings(courseWithLabs, missingLab, eligibleGroups).some(
      (warning) => /DMET TUTORIAL group 1 is missing its matching lab group/i.test(warning)
    )
  );
});

check("lecture group number must match its eligible study group number", () => {
  const changed = groups.map((group) =>
    group.type === "LECTURE" && group.major === "CS" && group.groupNumber === 1
      ? { ...group, groupNumber: 3 }
      : group
  );
  assert.ok(
    buildCurriculumWarnings(course, changed, eligibleGroups).some((warning) =>
      /CS study group 1 needs Lecture group 1/.test(warning)
    )
  );
});

check("courses without lecture hours do not gain a lecture-group requirement", () => {
  const labOnlyCourse = {
    code: "LAB101",
    lectureHours: 0,
    tutorialHours: 0,
    labHours: 2,
  };
  assert.deepEqual(
    buildCurriculumWarnings(
      labOnlyCourse,
      [slot("LAB", "CS", 1, 20)],
      [{ major: "CS", semester: 7, studyGroup: "1" }]
    ),
    []
  );
});

check("same study group number across different majors is accepted", () => {
  const result = validationResult(validateCreateOffering, baseOfferingPayload);
  assert.equal(result.nextCalled, true);
  assert.equal(result.statusCode, 200);
});

check("same major cannot list a study group number twice across semesters", () => {
  const payload = {
    ...baseOfferingPayload,
    eligibleGroups: [
      { major: "CS", semester: 7, studyGroup: "1" },
      { major: "CS", semester: 8, studyGroup: "1" },
    ],
  };
  const result = validationResult(validateCreateOffering, payload);
  assert.equal(result.nextCalled, false);
  assert.equal(result.statusCode, 400);
  assert.ok(result.payload.errors.some((error) => /study group number only once/i.test(error.message)));
});

check("same lecture number and time are allowed for different majors", () => {
  const payload = {
    ...baseOfferingPayload,
    groups: [
      { ...baseOfferingPayload.groups[0], day: "MONDAY", startTime: "08:15", endTime: "09:45", room: "H1" },
      { ...baseOfferingPayload.groups[1], day: "MONDAY", startTime: "08:15", endTime: "09:45", room: "H2" },
    ],
  };
  const result = validationResult(validateCreateOffering, payload);
  assert.equal(result.nextCalled, true);
});

check("unsupported timetable times are rejected by Joi and offering rules", () => {
  const invalidGroup = { ...groups[0], startTime: "08:00", endTime: "09:00" };
  assert.throws(() => assertGroupsAreValid([invalidGroup]), /approved timetable pairs/i);
  const result = validationResult(validateCreateOffering, {
    ...baseOfferingPayload,
    groups: [{ ...baseOfferingPayload.groups[0], startTime: "08:00", endTime: "09:00" }],
  });
  assert.equal(result.nextCalled, false);
  assert.equal(result.statusCode, 400);
});

const runScheduleSelectionChecks = async () => {
  const Course = require("../../src/models/Course");
  const CourseOffering = require("../../src/models/CourseOffering");
  const AcademicTerm = require("../../src/models/AcademicTerm");
  const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
  const originalMethods = {
    course: Course.findById,
    offering: CourseOffering.findById,
    term: AcademicTerm.findById,
    template: StandardScheduleTemplate.find,
  };
  const courseId = "000000000000000000000011";
  const offeringId = "000000000000000000000022";
  const termId = "000000000000000000000033";

  Course.findById = async () => ({
    ...course,
    _id: courseId,
    creditHours: 4,
    majors: ["CS", "DMET"],
    offeringSeasons: [],
  });
  CourseOffering.findById = async () => ({
    _id: offeringId,
    course: courseId,
    academicTerm: termId,
    publicationStatus: "PUBLISHED",
    eligibleGroups,
    groups,
  });
  AcademicTerm.findById = async () => ({ _id: termId, season: "SPRING" });
  StandardScheduleTemplate.find = () => ({ select() { return this; }, lean: async () => [] });

  const templateData = (major, tutorialGroupNumber, lectureGroupNumber = 1) => ({
    academicTerm: termId,
    major,
    semester: 7,
    studyGroup: "1",
    groupNumber: 1,
    publicationStatus: "PUBLISHED",
    courses: [
      {
        course: courseId,
        courseOffering: offeringId,
        lectureGroupNumber,
        tutorialGroupNumber,
      },
    ],
  });

  try {
    const csSchedule = await validateStandardScheduleTemplateData(templateData("CS", 1));
    const dmetSchedule = await validateStandardScheduleTemplateData(templateData("DMET", 1));
    assert.equal(csSchedule.courses[0].tutorialGroupNumber, 1);
    assert.equal(dmetSchedule.courses[0].tutorialGroupNumber, 1);
    checks.push("standard schedule selection resolves repeated group numbers in the template major");
    console.log("PASS standard schedule selection resolves repeated group numbers in the template major");

    await assert.rejects(
      validateStandardScheduleTemplateData(templateData("CS", 1, 2)),
      /belongs to Lecture Group 1/i
    );
    checks.push("standard schedule rejects a tutorial assigned to another lecture group");
    console.log("PASS standard schedule rejects a tutorial assigned to another lecture group");

  } finally {
    Course.findById = originalMethods.course;
    CourseOffering.findById = originalMethods.offering;
    AcademicTerm.findById = originalMethods.term;
    StandardScheduleTemplate.find = originalMethods.template;
  }
};

runAssignedCountChecks()
  .then(runCapacitySummaryCheck)
  .then(runScheduleSelectionChecks)
  .then(() => console.log(`\n${checks.length} Requirement 22 checks passed.`))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
