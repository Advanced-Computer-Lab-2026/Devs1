// Demand Oracle, step 3: how many lecture / tutorial / lab groups each course needs in
// the next term, at the caution level the Administrator picks (decision 7).
// Pure functions only; nothing is written.
//
// Formulation (docs/demand-oracle-formulation.md, step 3). For course c, component k and
// major m, with demand D at the chosen level and group size s:
//   minimise n  subject to  n * s >= D,  n integer >= 0.
// Courses, components and majors share no constraint here (rooms and instructors are
// not modelled, slots come in step 4), so the problem separates and its optimum is the
// closed form n* = ceil(D / s) (0 when D = 0). No solver is needed; a test checks the
// closed form against brute force.

const CAPACITY_VERSION = "demand-oracle/groups-1";
const LEVELS = { mean: "Average", p75: "Safe (75%)", p90: "Very safe (90%)" };
const DEFAULT_LEVEL = "p90";

const id = (value) => String(value?._id ?? value);

// A group that meets twice a week is stored as two rows with the same number, so groups
// are counted by (major, groupNumber), never by row.
const distinctGroups = (offerings, component) => {
  const groups = new Map();
  for (const offering of offerings) {
    for (const row of offering.groups || []) {
      if (row.type !== component) continue;
      const key = `${row.major || ""}|${row.groupNumber}`;
      const current = groups.get(key);
      groups.set(key, {
        major: row.major || null,
        groupNumber: row.groupNumber,
        capacity: Math.max(current?.capacity || 0, row.maximumCapacity || 0),
      });
    }
  }
  return [...groups.values()];
};

// Smallest whole number of groups whose seats cover the demand. The tolerance stops
// floating-point noise (e.g. 50.0000000001 / 50) from adding a group.
const groupsNeeded = (demand, groupSize) => {
  if (!(demand > 0)) return 0;
  return Math.ceil(demand / groupSize - 1e-9);
};

const mostCommon = (values) => {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  // Most frequent; ties go to the smaller size (the cautious choice for counting groups).
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
};

/**
 * Group size for (course, component, major), from data only, first match wins:
 *  1. the course's groups of that component in the target term (same major first);
 *  2. the course's groups of that component in the latest earlier term that had any;
 *  3. the most common size of that component across all offerings of every term.
 * Returns null when there is no group of that component anywhere (nothing is invented).
 */
const groupSizeResolver = ({ targetOfferings, pastOfferings, compareTerms }) => {
  const byCourse = (offerings) => {
    const map = new Map();
    for (const offering of offerings) {
      const key = id(offering.course);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(offering);
    }
    return map;
  };
  const target = byCourse(targetOfferings);
  const past = byCourse([...pastOfferings].sort((a, b) => compareTerms(b.academicTerm, a.academicTerm)));
  const everywhere = {};

  return (courseId, component, major) => {
    const sizes = (groups) => groups.map((group) => group.capacity).filter((capacity) => capacity > 0);

    // This course next term: the same major's groups first, then any major's.
    const nextTerm = distinctGroups(target.get(courseId) || [], component);
    const sameMajor = sizes(nextTerm.filter((group) => !major || group.major === major));
    const inTarget = sameMajor.length ? sameMajor : sizes(nextTerm);
    if (inTarget.length) return { seats: mostCommon(inTarget), source: "this course, next term" };

    const earlier = past.get(courseId) || [];
    for (const offering of earlier) {
      const termSizes = sizes(distinctGroups([offering], component));
      if (termSizes.length) {
        const term = offering.academicTerm;
        return { seats: mostCommon(termSizes), source: `this course, ${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}` };
      }
    }

    if (!(component in everywhere)) {
      // Group numbers repeat across courses, so groups are taken offering by offering.
      everywhere[component] = mostCommon(
        [...targetOfferings, ...pastOfferings].flatMap((offering) => sizes(distinctGroups([offering], component)))
      );
    }
    if (everywhere[component]) return { seats: everywhere[component], source: `usual ${component.toLowerCase()} size` };
    return null;
  };
};

/**
 * forecast: output of forecastDemand (courses carry `demandByMajor` and `components`).
 * targetOfferings / pastOfferings: offerings with groups (type, major, groupNumber,
 * maximumCapacity); past ones carry `academicTerm` { academicYear, season }.
 */
// `groupSizes` (step 5, what-if): { LECTURE: 40, ... } replaces the size from the data.
const recommendGroups = ({ forecast, targetOfferings, pastOfferings, compareTerms, level = DEFAULT_LEVEL, groupSizes = {} }) => {
  const fromData = groupSizeResolver({ targetOfferings, pastOfferings, compareTerms });
  const sizeFor = (courseId, component, major) =>
    groupSizes[component] ? { seats: groupSizes[component], source: "what-if size" } : fromData(courseId, component, major);
  const offeringsByCourse = new Map();
  for (const offering of targetOfferings) {
    const key = id(offering.course);
    if (!offeringsByCourse.has(key)) offeringsByCourse.set(key, []);
    offeringsByCourse.get(key).push(offering);
  }

  const courses = forecast.courses.map((course) => {
    const offerings = offeringsByCourse.get(course.courseId) || [];
    const rows = [];
    for (const component of course.components) {
      const existing = distinctGroups(offerings, component);
      // Groups without a major (older offerings) are open to everyone, so that component
      // is planned for all majors together.
      const shared = existing.some((group) => !group.major);
      const majors = shared
        ? [null]
        : [...new Set([...Object.keys(course.demandByMajor), ...existing.map((group) => group.major)])].sort();

      for (const major of majors) {
        const demand = major ? course.demandByMajor[major] : course.demand;
        const summary = demand || { expected: 0, p75: 0, p90: 0 };
        const atLevel = level === "mean" ? summary.expected : summary[level];
        const mine = existing.filter((group) => !major || group.major === major);
        const groupSize = sizeFor(course.courseId, component, major);
        const recommended = groupSize ? groupsNeeded(atLevel, groupSize.seats) : null;
        const change = recommended === null ? null : recommended - mine.length;
        rows.push({
          component,
          major,
          demand: { expected: summary.expected, p75: summary.p75, p90: summary.p90, atLevel },
          groupSize,
          existing: { groups: mine.length, seats: mine.reduce((sum, group) => sum + group.capacity, 0) },
          recommendedGroups: recommended,
          change,
          status: recommended === null ? "NO_GROUP_SIZE" : change > 0 ? "ADD" : change < 0 ? "MORE_THAN_NEEDED" : "ENOUGH",
        });
      }
    }
    return {
      courseId: course.courseId,
      code: course.code,
      name: course.name,
      offered: course.offered,
      publicationStatuses: course.publicationStatuses,
      rows,
    };
  });

  const totals = {};
  for (const course of courses) {
    for (const row of course.rows) {
      totals[row.component] = totals[row.component] || { groupsToAdd: 0, groupsMoreThanNeeded: 0 };
      if (row.change > 0) totals[row.component].groupsToAdd += row.change;
      if (row.change < 0) totals[row.component].groupsMoreThanNeeded -= row.change;
    }
  }

  return {
    method: CAPACITY_VERSION,
    level,
    levelLabel: LEVELS[level],
    targetTerm: forecast.targetTerm,
    totals,
    courses,
    electives: forecast.electives.map(({ studentList, ...pool }) => ({
      ...pool,
      seatsShort: Math.max(0, pool.seatsNeeded - pool.lectureSeatsOffered),
    })),
    assumptions: [
      "Each course, component and major is planned on its own: rooms, instructors and time slots are not limited here.",
      "Groups meeting more than once a week count once.",
      "Tutorial and lab groups are counted from demand; they are not tied to a particular lecture group.",
      "Cancelled offerings do not count as existing groups.",
      "Group sizes come from existing offerings (this course first); no size is invented.",
    ],
  };
};

module.exports = { CAPACITY_VERSION, LEVELS, DEFAULT_LEVEL, distinctGroups, groupsNeeded, recommendGroups };
