// Demand Oracle, step 5 (what-if). Pure tests of the comparison and the group-size
// override; the pass-rate change and the API are tested in testDemandOracleForecast.js,
// which has the database fixture.
const assert = require("node:assert/strict");
const { compareScenario } = require("../../src/services/demandOracle/simulate");
const { recommendGroups } = require("../../src/services/demandOracle/capacity");
const { compareTerms } = require("../../src/services/demandOracle/forecast");

let passed = 0;
const check = (label, run) => { run(); console.log(`PASS ${label}`); passed += 1; };

const summary = (expected, p75 = expected, p90 = expected) => ({ expected, p75, p90 });
const forecastCourse = (courseId, components, demandByMajor) => ({
  courseId, code: courseId, name: courseId, components, demandByMajor,
  demand: summary(Object.values(demandByMajor).reduce((s, d) => s + d.expected, 0)),
  offered: true, publicationStatuses: ["DRAFT"],
});
const group = (type, major, groupNumber, maximumCapacity) => ({ type, major, groupNumber, maximumCapacity, day: "MONDAY" });
const forecastOf = (courses) => ({ targetTerm: { academicYear: "2026/2027", season: "SPRING" }, courses, electives: [], passRates: { overall: 0.8 } });
const offerings = [
  { course: "A", groups: [group("LECTURE", "CS", 1, 30)] },
  { course: "B", groups: [group("LECTURE", "CS", 1, 30), group("TUTORIAL", "CS", 1, 15)] },
];
const recommend = (forecast, groupSizes) =>
  recommendGroups({ forecast, targetOfferings: offerings, pastOfferings: [], compareTerms, level: "p90", groupSizes });

// Hand-computed: A has 20 CS students, B has 25. Group sizes 30 (lectures), 15 (tutorial).
//   Data sizes: A lecture 1, B lecture 1, B tutorial ceil(25/15) = 2 (ADD 1).
//   Lecture size 10: A lecture 2 (ADD 1), B lecture 3 (ADD 2); B tutorial unchanged.
const base = forecastOf([forecastCourse("A", ["LECTURE"], { CS: summary(20) }), forecastCourse("B", ["LECTURE", "TUTORIAL"], { CS: summary(25) })]);

check("a group-size change replaces the size from the data for that part only", () => {
  const rec = recommend(base, { LECTURE: 10 });
  const rows = (code) => rec.courses.find((c) => c.code === code).rows;
  assert.deepEqual(rows("A")[0].groupSize, { seats: 10, source: "what-if size" });
  assert.deepEqual(rows("B").map((r) => [r.component, r.groupSize.seats, r.recommendedGroups]), [["LECTURE", 10, 3], ["TUTORIAL", 15, 2]]);
  assert.deepEqual(recommend(base, {}), recommend(base, undefined));
  assert.equal(recommend(base, {}).courses[0].rows[0].groupSize.source, "this course, next term");
});

check("hand-computed comparison: only changed rows, biggest change in groups first", () => {
  const result = compareScenario({
    baseline: { forecast: base, recommendation: recommend(base, {}) },
    scenario: { forecast: base, recommendation: recommend(base, { LECTURE: 10 }) },
    changes: { passRateChange: 0, groupSizes: { LECTURE: 10 } },
  });
  assert.deepEqual(result.rows.map((r) => [r.code, r.component, r.groups.before, r.groups.after, r.groups.change, r.status]), [
    ["B", "LECTURE", 1, 3, 2, "ADD"],
    ["A", "LECTURE", 1, 2, 1, "ADD"],
  ]);
  assert.deepEqual(result.rows[0].groupSize, { before: 30, after: 10 });
  assert.equal(result.unchangedRows, 1); // B tutorial
  assert.deepEqual(result.totals.before, { expectedStudents: 45, groupsToAdd: 1, groupsMoreThanNeeded: 0, rowsNeedingGroups: 1 });
  assert.deepEqual(result.totals.after, { expectedStudents: 45, groupsToAdd: 4, groupsMoreThanNeeded: 0, rowsNeedingGroups: 3 });
});

check("demand changes are reported even when the group count stays the same", () => {
  const fewer = forecastOf([forecastCourse("A", ["LECTURE"], { CS: summary(12) }), forecastCourse("B", ["LECTURE", "TUTORIAL"], { CS: summary(25) })]);
  const result = compareScenario({
    baseline: { forecast: base, recommendation: recommend(base, {}) },
    scenario: { forecast: fewer, recommendation: recommend(fewer, {}) },
    changes: { passRateChange: -10, groupSizes: {} },
  });
  assert.deepEqual(result.rows.map((r) => [r.code, r.students, r.groups.change]), [["A", { before: 20, after: 12, change: -8 }, 0]]);
  assert.deepEqual([result.totals.before.expectedStudents, result.totals.after.expectedStudents], [45, 37]);
});

check("no change gives no changed rows; same input gives the same output", () => {
  const input = {
    baseline: { forecast: base, recommendation: recommend(base, {}) },
    scenario: { forecast: base, recommendation: recommend(base, {}) },
    changes: { passRateChange: 0, groupSizes: {} },
  };
  const result = compareScenario(input);
  assert.deepEqual(result.rows, []);
  assert.equal(result.unchangedRows, 3);
  assert.deepEqual(compareScenario(input), result);
});

check("a row with no known group size stays comparable (null groups, no crash)", () => {
  const lab = forecastOf([forecastCourse("C", ["LAB"], { CS: summary(5) })]);
  const result = compareScenario({
    baseline: { forecast: lab, recommendation: recommend(lab, {}) },
    scenario: { forecast: lab, recommendation: recommend(lab, { LAB: 4 }) },
    changes: { passRateChange: 0, groupSizes: { LAB: 4 } },
  });
  assert.deepEqual([result.rows[0].statusBefore, result.rows[0].status, result.rows[0].groups], ["NO_GROUP_SIZE", "ADD", { before: null, after: 2, change: null }]);
});

console.log(`\n${passed} checks passed.`);
