// Demand Oracle, step 5 (COULD): what-if scenarios. Pure functions only; nothing is
// written. A scenario changes inputs, never the method: the same forecast (step 1) and
// group counts (step 3) run once on the data as it is and once with the changes, and the
// two results are compared row by row. Deterministic: no random numbers are used.
//
// Changes the Administrator can make:
//   passRateChange  percentage points added to every first-attempt pass rate (kept within
//                   0-100%). It moves the chance that a student moving up passes the
//                   prerequisite they are taking now; retakes and plans are certain anyway.
//   groupSizes      { LECTURE, TUTORIAL, LAB }: seats per new group, replacing the size
//                   taken from existing offerings.

const SIMULATION_VERSION = "demand-oracle/what-if-1";

const rowKey = (courseId, row) => `${courseId}|${row.component}|${row.major || ""}`;
const round1 = (value) => Math.round(value * 10) / 10;
const sum = (values) => values.reduce((total, value) => total + value, 0);

const totalsOf = (forecast, recommendation) => ({
  expectedStudents: round1(sum(forecast.courses.map((course) => course.demand.expected))),
  groupsToAdd: sum(Object.values(recommendation.totals).map((total) => total.groupsToAdd)),
  groupsMoreThanNeeded: sum(Object.values(recommendation.totals).map((total) => total.groupsMoreThanNeeded)),
  rowsNeedingGroups: sum(recommendation.courses.map((course) => course.rows.filter((row) => row.status === "ADD").length)),
});

/**
 * baseline / scenario: { forecast, recommendation } computed with and without the changes.
 * Returns the totals side by side and every course row whose students or groups changed.
 */
const compareScenario = ({ baseline, scenario, changes }) => {
  const before = new Map();
  for (const course of baseline.recommendation.courses) {
    for (const row of course.rows) before.set(rowKey(course.courseId, row), row);
  }

  const rows = [];
  for (const course of scenario.recommendation.courses) {
    for (const row of course.rows) {
      const old = before.get(rowKey(course.courseId, row));
      const studentsBefore = old ? old.demand.atLevel : 0;
      const groupsBefore = old ? old.recommendedGroups : 0;
      if (studentsBefore === row.demand.atLevel && groupsBefore === row.recommendedGroups && old?.status === row.status) continue;
      rows.push({
        courseId: course.courseId,
        code: course.code,
        name: course.name,
        component: row.component,
        major: row.major,
        offeredGroups: row.existing.groups,
        students: { before: studentsBefore, after: row.demand.atLevel, change: round1(row.demand.atLevel - studentsBefore) },
        groups: {
          before: groupsBefore,
          after: row.recommendedGroups,
          change: groupsBefore === null || row.recommendedGroups === null ? null : row.recommendedGroups - groupsBefore,
        },
        groupSize: { before: old?.groupSize?.seats ?? null, after: row.groupSize?.seats ?? null },
        statusBefore: old?.status ?? null,
        status: row.status,
      });
    }
  }
  // Biggest change in groups first, then in students, then by course code.
  rows.sort((a, b) => Math.abs(b.groups.change || 0) - Math.abs(a.groups.change || 0)
    || Math.abs(b.students.change) - Math.abs(a.students.change)
    || a.code.localeCompare(b.code) || a.component.localeCompare(b.component));

  const rowCount = sum(scenario.recommendation.courses.map((course) => course.rows.length));
  return {
    method: SIMULATION_VERSION,
    changes,
    level: scenario.recommendation.level,
    levelLabel: scenario.recommendation.levelLabel,
    targetTerm: scenario.recommendation.targetTerm,
    passRates: { before: baseline.forecast.passRates.overall, after: scenario.forecast.passRates.overall },
    totals: { before: totalsOf(baseline.forecast, baseline.recommendation), after: totalsOf(scenario.forecast, scenario.recommendation) },
    rows,
    unchangedRows: rowCount - rows.length,
    assumptions: [
      "The scenario reruns the same forecast and group counts with the changes; only the inputs differ.",
      "A pass-rate change moves every course's first-attempt pass rate by the same number of points, kept within 0-100%.",
      "Retakes and graduation plans are certain, so a pass-rate change does not affect them.",
      "A group-size change applies to every course; sizes not changed still come from existing offerings.",
      "Nothing is saved or changed in the offerings.",
    ],
  };
};

module.exports = { SIMULATION_VERSION, compareScenario };
