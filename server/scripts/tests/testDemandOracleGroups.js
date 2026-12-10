// Demand Oracle, step 3 (group counts). Pure tests; the API checks for this step live
// in testDemandOracleForecast.js, which has the database fixture.
//
// Hand-computed example (90% level unless stated):
//   CSEN 501 (lecture + tutorial). CS demand 2.6 / 3 / 3; DMET demand 28 / 33 / 47.
//     Next term: CS lecture 1 (two weekly rows, 50 seats), CS tutorial 1 (25 seats).
//     Lecture CS 50 -> 1, have 1 ENOUGH. Lecture DMET: no DMET group, so this course's CS
//     size 50 -> 47/50 -> 1, ADD 1. Tutorial CS 1 ENOUGH; tutorial DMET 25 -> 2, ADD 2.
//   CSEN 900 (lecture, DMET 28 / 33 / 47), not offered next term. Earlier terms: 99 seats
//     (Winter 2024/2025), 30 seats (Winter 2025/2026) -> latest wins, 30:
//     mean 28 -> 1, p75 33 -> 2, p90 47 -> 2, ADD 2.
const assert = require("node:assert/strict");
const { distinctGroups, groupsNeeded, recommendGroups } = require("../../src/services/demandOracle/capacity");
const { compareTerms } = require("../../src/services/demandOracle/forecast");

let passed = 0;
const check = (label, run) => { run(); console.log(`PASS ${label}`); passed += 1; };

const row = (type, major, groupNumber, maximumCapacity, day = "MONDAY") => ({ type, major, groupNumber, maximumCapacity, day });
const summary = (expected, p75, p90) => ({ expected, p75, p90 });
const forecastCourse = (courseId, code, components, demandByMajor, extra = {}) => ({
  courseId, code, name: code, components, demandByMajor,
  demand: summary(
    Object.values(demandByMajor).reduce((s, d) => s + d.expected, 0),
    Object.values(demandByMajor).reduce((s, d) => s + d.p75, 0),
    Object.values(demandByMajor).reduce((s, d) => s + d.p90, 0)
  ),
  offered: true, publicationStatuses: ["DRAFT"], ...extra,
});

const forecast = {
  targetTerm: { id: "t", academicYear: "2026/2027", season: "SPRING" },
  courses: [
    forecastCourse("c501", "CSEN 501", ["LECTURE", "TUTORIAL"], { CS: summary(2.6, 3, 3), DMET: summary(28, 33, 47) }),
    forecastCourse("c600", "CSEN 600", ["LAB"], { CS: summary(5, 5, 5) }, { offered: false, publicationStatuses: [] }),
    forecastCourse("c700", "CSEN 700", ["LECTURE"], { CS: summary(10, 10, 10) }),
    forecastCourse("c800", "CSEN 800", ["LECTURE"], { CS: summary(30, 31, 33), DMET: summary(20, 21, 22) }),
    forecastCourse("c900", "CSEN 900", ["LECTURE"], { DMET: summary(28, 33, 47) }, { offered: false, publicationStatuses: [] }),
  ],
  electives: [{ semester: 10, students: 12, seatsNeeded: 24, electivesPerStudent: 2, offeredCourses: ["ELEC 1001"], lectureSeatsOffered: 20, studentList: [] }],
};
const targetOfferings = [
  { course: "c501", groups: [row("LECTURE", "CS", 1, 50), row("LECTURE", "CS", 1, 50, "WEDNESDAY"), row("TUTORIAL", "CS", 1, 25)] },
  { course: "c700", groups: [row("LECTURE", "CS", 1, 50), row("LECTURE", "CS", 2, 50), row("LECTURE", "CS", 3, 50)] },
  // Older offering style: groups without a major are open to all majors.
  { course: "c800", groups: [row("LECTURE", undefined, 1, 40)] },
];
const pastOfferings = [
  { course: "c900", academicTerm: { academicYear: "2024/2025", season: "WINTER" }, groups: [row("LECTURE", "DMET", 1, 99)] },
  { course: "c900", academicTerm: { academicYear: "2025/2026", season: "WINTER" }, groups: [row("LECTURE", "DMET", 1, 30)] },
];
const run = (level) => recommendGroups({ forecast, targetOfferings, pastOfferings, compareTerms, level });
const find = (result, code, component, major) =>
  result.courses.find((c) => c.code === code).rows.find((r) => r.component === component && r.major === major);

check("closed form equals brute force: smallest n with n * size >= demand", () => {
  for (let size = 1; size <= 60; size += 1) {
    for (let tenths = 0; tenths <= 2000; tenths += 7) {
      const demand = tenths / 10;
      let brute = 0;
      while (brute * size < demand) brute += 1;
      assert.equal(groupsNeeded(demand, size), brute, `demand ${demand}, size ${size}`);
    }
  }
  assert.equal(groupsNeeded(50, 50), 1);
  assert.equal(groupsNeeded(0, 50), 0);
});

check("more seats per group never needs more groups; more demand never needs fewer", () => {
  for (let demand = 0; demand <= 120; demand += 3) {
    for (let size = 1; size < 60; size += 1) {
      assert.ok(groupsNeeded(demand, size + 1) <= groupsNeeded(demand, size));
      assert.ok(groupsNeeded(demand + 1, size) >= groupsNeeded(demand, size));
    }
  }
});

check("a group meeting twice a week counts once", () => {
  const groups = distinctGroups(targetOfferings.slice(0, 1), "LECTURE");
  assert.deepEqual(groups, [{ major: "CS", groupNumber: 1, capacity: 50 }]);
});

check("hand-computed example at the default level (90%)", () => {
  const result = run();
  assert.equal(result.level, "p90");
  assert.equal(result.levelLabel, "Very safe (90%)");
  assert.deepEqual(find(result, "CSEN 501", "LECTURE", "CS"), {
    component: "LECTURE", major: "CS", demand: { expected: 2.6, p75: 3, p90: 3, atLevel: 3 },
    groupSize: { seats: 50, source: "this course, next term" },
    existing: { groups: 1, seats: 50 }, recommendedGroups: 1, change: 0, status: "ENOUGH",
  });
  const dmetLecture = find(result, "CSEN 501", "LECTURE", "DMET");
  assert.deepEqual(dmetLecture.groupSize, { seats: 50, source: "this course, next term" }); // other major's size
  assert.deepEqual([dmetLecture.existing.groups, dmetLecture.recommendedGroups, dmetLecture.change, dmetLecture.status], [0, 1, 1, "ADD"]);
  const dmetTutorial = find(result, "CSEN 501", "TUTORIAL", "DMET");
  assert.deepEqual(dmetTutorial.groupSize, { seats: 25, source: "this course, next term" });
  assert.deepEqual([dmetTutorial.recommendedGroups, dmetTutorial.status], [2, "ADD"]);
  const past = find(result, "CSEN 900", "LECTURE", "DMET");
  assert.deepEqual(past.groupSize, { seats: 30, source: "this course, Winter 2025/2026" }); // latest earlier term wins
  assert.deepEqual([past.recommendedGroups, past.status], [2, "ADD"]);
  assert.equal(find(result, "CSEN 501", "TUTORIAL", "CS").status, "ENOUGH");
});

check("the caution level changes the demand planned for", () => {
  assert.equal(find(run("mean"), "CSEN 900", "LECTURE", "DMET").recommendedGroups, 1); // 28 / 30
  assert.equal(find(run("p75"), "CSEN 900", "LECTURE", "DMET").recommendedGroups, 2); // 33 / 30
  for (const level of ["mean", "p75", "p90"]) {
    const atLevel = find(run(level), "CSEN 900", "LECTURE", "DMET").demand.atLevel;
    assert.equal(atLevel, { mean: 28, p75: 33, p90: 47 }[level]);
  }
});

check("no group of that kind anywhere: no size is invented", () => {
  const lab = find(run(), "CSEN 600", "LAB", "CS");
  assert.deepEqual([lab.groupSize, lab.recommendedGroups, lab.change, lab.status], [null, null, null, "NO_GROUP_SIZE"]);
});

check("usual size counts every course's groups separately, even with the same number", () => {
  // Three courses each have "CS lecture 1": sizes 10, 10 and 60. The usual size is 10.
  const result = recommendGroups({
    forecast: { targetTerm: forecast.targetTerm, electives: [], courses: [forecastCourse("new", "CSEN 999", ["LECTURE"], { CS: summary(25, 25, 25) }, { offered: false })] },
    targetOfferings: [10, 10, 60].map((seats, i) => ({ course: `other${i}`, groups: [row("LECTURE", "CS", 1, seats)] })),
    pastOfferings: [],
    compareTerms,
  });
  assert.deepEqual(find(result, "CSEN 999", "LECTURE", "CS").groupSize, { seats: 10, source: "usual lecture size" });
  assert.equal(find(result, "CSEN 999", "LECTURE", "CS").recommendedGroups, 3);
});

check("more groups than needed are reported, not removed", () => {
  const lecture = find(run(), "CSEN 700", "LECTURE", "CS");
  assert.deepEqual([lecture.existing.groups, lecture.recommendedGroups, lecture.change, lecture.status], [3, 1, -2, "MORE_THAN_NEEDED"]);
});

check("groups without a major are planned for all majors together", () => {
  const rows = run().courses.find((c) => c.code === "CSEN 800").rows;
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].major, rows[0].demand.atLevel, rows[0].groupSize.seats, rows[0].recommendedGroups, rows[0].change], [null, 55, 40, 2, 1]);
});

check("totals add up the per-row changes; elective seats short are reported", () => {
  const result = run();
  assert.deepEqual(result.totals, {
    LECTURE: { groupsToAdd: 4, groupsMoreThanNeeded: 2 },
    TUTORIAL: { groupsToAdd: 2, groupsMoreThanNeeded: 0 },
    LAB: { groupsToAdd: 0, groupsMoreThanNeeded: 0 },
  });
  assert.equal(result.electives[0].seatsShort, 4);
  assert.equal(result.electives[0].studentList, undefined);
});

console.log(`\n${passed} checks passed.`);
