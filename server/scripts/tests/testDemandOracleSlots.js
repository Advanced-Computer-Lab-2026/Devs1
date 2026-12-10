// Demand Oracle, step 4 (suggested slots). Pure tests; the API check lives in
// testDemandOracleForecast.js, which has the database fixture.
//
// Hand-computed example: two time slots A (08:15) and B (10:00); days come from the
// offerings. Course NEW needs 1 more CS lecture group.
//   Student s1 (CS) may take NEW (chance 1), X (chance 0.9) and Y (chance 0.2).
//   X has one CS lecture group, Saturday A; Y has one CS lecture group, Saturday B.
//   With only Saturday in use: a NEW lecture at A blocks X (0.9), at B blocks Y (0.2),
//   so B is suggested, with 1 student and 0.2 expected students with a clash.
const assert = require("node:assert/strict");
const { suggestSlots } = require("../../src/services/demandOracle/slots");

let passed = 0;
const check = (label, run) => { run(); console.log(`PASS ${label}`); passed += 1; };

const A = { start: "08:15", end: "09:45" };
const B = { start: "10:00", end: "11:30" };
const row = (type, major, groupNumber, day, slot) => ({ type, major, groupNumber, day, startTime: slot.start, endTime: slot.end });
const student = (studentId, probability, major = "CS") => ({ studentId, major, probability });
const course = (courseId, components, students) => ({ courseId, code: courseId, components, students });
const addRow = (component, major, change, extra = {}) => ({ component, major, change, status: "ADD", ...extra });
const recommendation = (rows) => ({ level: "p90", courses: rows.map(([courseId, r]) => ({ courseId, code: courseId, rows: r })) });
const run = ({ rows, courses, offerings, slotPairs = [A, B] }) =>
  suggestSlots({ recommendation: recommendation(rows), forecast: { courses }, targetOfferings: offerings, slotPairs });
const rowOf = (result, courseId, i = 0) => result.courses.find((c) => c.courseId === courseId).rows[i];

const base = {
  courses: [
    course("NEW", ["LECTURE"], [student("s1", 1)]),
    course("X", ["LECTURE"], [student("s1", 0.9)]),
    course("Y", ["LECTURE"], [student("s1", 0.2)]),
  ],
  offerings: [
    { course: "X", groups: [row("LECTURE", "CS", 1, "SATURDAY", A)] },
    { course: "Y", groups: [row("LECTURE", "CS", 1, "SATURDAY", B)] },
  ],
};

check("hand-computed example: the slot blocking the less likely course is chosen", () => {
  const result = run({ ...base, rows: [["NEW", [addRow("LECTURE", "CS", 1)]]] });
  assert.deepEqual(rowOf(result, "NEW").suggestedSlots, [{
    meetings: [{ day: "SATURDAY", startTime: "10:00", endTime: "11:30" }],
    studentsWithClash: 1, expectedStudentsWithClash: 0.2,
  }]);
  assert.deepEqual(result.slots.days, ["SATURDAY"]);
  assert.deepEqual(result.slots.times, ["08:15-09:45", "10:00-11:30"]);
});

check("a free day is preferred: no student loses access to another course", () => {
  const offerings = [...base.offerings, { course: "Z", groups: [row("LECTURE", "DMET", 1, "SUNDAY", A)] }];
  const [suggestion] = rowOf(run({ ...base, offerings, rows: [["NEW", [addRow("LECTURE", "CS", 1)]]] }), "NEW").suggestedSlots;
  assert.equal(suggestion.meetings[0].day, "SUNDAY");
  assert.equal(suggestion.studentsWithClash, 0);
});

check("overlapping one of two parallel groups is not a clash", () => {
  const offerings = [
    { course: "X", groups: [row("LECTURE", "CS", 1, "SATURDAY", A), row("LECTURE", "CS", 2, "SATURDAY", B)] },
  ];
  const courses = [course("NEW", ["LECTURE"], [student("s1", 1)]), course("X", ["LECTURE"], [student("s1", 1)])];
  const [suggestion] = rowOf(run({ courses, offerings, rows: [["NEW", [addRow("LECTURE", "CS", 1)]]] }), "NEW").suggestedSlots;
  assert.equal(suggestion.studentsWithClash, 0);
});

check("brute force: the suggestion has the fewest expected clashes of all slots", () => {
  // Three slots, three courses with single groups at each slot, chances 0.7 / 0.3 / 0.5.
  const C = { start: "11:45", end: "13:15" };
  const chances = { X: 0.7, Y: 0.3, W: 0.5 };
  const slotOf = { X: A, Y: B, W: C };
  const courses = [course("NEW", ["LECTURE"], [student("s1", 1)]),
    ...Object.entries(chances).map(([c, p]) => course(c, ["LECTURE"], [student("s1", p)]))];
  const offerings = Object.keys(chances).map((c) => ({ course: c, groups: [row("LECTURE", "CS", 1, "SATURDAY", slotOf[c])] }));
  const result = run({ courses, offerings, slotPairs: [A, B, C], rows: [["NEW", [addRow("LECTURE", "CS", 1)]]] });
  const best = Object.entries(chances).sort((a, b) => a[1] - b[1])[0];
  assert.equal(rowOf(result, "NEW").suggestedSlots[0].meetings[0].startTime, slotOf[best[0]].start);
  assert.equal(rowOf(result, "NEW").suggestedSlots[0].expectedStudentsWithClash, best[1]);
});

check("a new tutorial avoids the course's only lecture group", () => {
  const courses = [course("NEW", ["LECTURE", "TUTORIAL"], [student("s1", 1)])];
  const offerings = [{ course: "NEW", groups: [row("LECTURE", "CS", 1, "SATURDAY", A), row("TUTORIAL", "CS", 1, "SATURDAY", B)] }];
  const [suggestion] = rowOf(run({ courses, offerings, rows: [["NEW", [addRow("TUTORIAL", "CS", 1)]]] }), "NEW").suggestedSlots;
  assert.equal(suggestion.meetings[0].startTime, "10:00"); // A would block the lecture
  assert.equal(suggestion.studentsWithClash, 0);
});

check("a group meeting twice a week gets two meetings on different days", () => {
  const courses = [course("NEW", ["LECTURE"], [student("s1", 1)])];
  const offerings = [{ course: "NEW", groups: [row("LECTURE", "CS", 1, "SATURDAY", A), row("LECTURE", "CS", 1, "MONDAY", A)] }];
  const [suggestion] = rowOf(run({ courses, offerings, rows: [["NEW", [addRow("LECTURE", "CS", 1)]]] }), "NEW").suggestedSlots;
  assert.equal(suggestion.meetings.length, 2);
  assert.notEqual(suggestion.meetings[0].day, suggestion.meetings[1].day);
});

check("two new groups are spread over different slots", () => {
  const courses = [course("NEW", ["LECTURE"], [student("s1", 1)])];
  const offerings = [{ course: "OTHER", groups: [row("LECTURE", "DMET", 1, "SATURDAY", A)] }];
  const { suggestedSlots } = rowOf(run({ courses, offerings, rows: [["NEW", [addRow("LECTURE", "CS", 2)]]] }), "NEW");
  assert.equal(suggestedSlots.length, 2);
  assert.notDeepEqual(suggestedSlots[0].meetings, suggestedSlots[1].meetings);
});

check("a suggested group counts in later checks: new lecture and tutorial never share a slot", () => {
  // NEW has no groups yet. Its first lecture goes to the free slot; the tutorial placed
  // after it must avoid that slot, or its students could not attend both. BUSY (needed
  // by nobody) makes slot B as busy as A once the lecture is placed, so load alone would
  // put the tutorial on top of the lecture.
  const courses = [course("NEW", ["LECTURE", "TUTORIAL"], [student("s1", 1)])];
  const offerings = [{ course: "BUSY", groups: [row("LECTURE", "CS", 1, "SATURDAY", B)] }];
  const result = run({ courses, offerings, rows: [["NEW", [addRow("LECTURE", "CS", 1), addRow("TUTORIAL", "CS", 1)]]] });
  const [lecture] = rowOf(result, "NEW", 0).suggestedSlots;
  const [tutorial] = rowOf(result, "NEW", 1).suggestedSlots;
  assert.notDeepEqual(lecture.meetings, tutorial.meetings);
  assert.equal(tutorial.studentsWithClash, 0);
});

check("rows that are not ADD are left unchanged; same input gives the same output", () => {
  const enough = { component: "LECTURE", major: "CS", change: 0, status: "ENOUGH" };
  const input = { ...base, rows: [["NEW", [enough, addRow("LECTURE", "CS", 1)]]] };
  const first = run(input);
  assert.deepEqual(rowOf(first, "NEW", 0), enough);
  assert.deepEqual(first, run(input));
});

check("no timetabled offerings next term: no slot is invented", () => {
  const result = run({ courses: base.courses, offerings: [], rows: [["NEW", [addRow("LECTURE", "CS", 1)]]] });
  assert.deepEqual(result.slots.days, []);
  assert.deepEqual(rowOf(result, "NEW").suggestedSlots, []);
});

console.log(`\n${passed} checks passed.`);
