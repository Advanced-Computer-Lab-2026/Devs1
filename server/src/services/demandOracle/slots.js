// Demand Oracle, step 4 (SHOULD): a suggested clash-free day and time for every group
// that step 3 recommends adding. Pure functions only; nothing is written.
//
// Formulation (docs/demand-oracle-formulation.md, step 4). For a new group of course c,
// component k and major m:
//   Candidate slots: the allowed time pairs (constants/slotTimes) on every day the target
//     term already teaches on. A group meets w times a week (w = how often this course's
//     existing groups of that component meet, else 1), each meeting on a different day.
//   Students affected: the forecast's students who may need c (major m).
//   Hard clash for student s at slot set S: some other course c' (or another component
//     of c) that s may need next term has groups for s's major, and EVERY one of those
//     groups meets during S, so s could not attend it at all.
//   Rank slot sets by: expected students with a clash (sum over s of the chance s takes c
//     times the largest chance s takes a clashing course), then how busy the slot already
//     is for major m (fewer groups first, to spread the timetable), then day and time.
//   Several new groups are placed one after another; each placed group counts as busy and
//   as a group of its course, so later suggestions are checked against it too.
// Rooms and instructors are not modelled, and students' choices among parallel groups
// are unknown, so "clash-free" means: every student can still reach at least one group
// of each other course they need, checked course by course (a necessary condition).

const { timeToMinutes, overlaps } = require("../../utils/timetable");
const { MAJORS, id, mostCommon, round1 } = require("./util");

const SLOTS_VERSION = "demand-oracle/slots-1";
const WEEK = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"];

const meetingOf = ({ day, startTime, endTime }) => ({ day, startTime, endTime, start: timeToMinutes(startTime), end: timeToMinutes(endTime) });
const overlap = (a, b) => a.day === b.day && overlaps(a, b);

// Groups of the target term keyed by course|component, each with its weekly meetings.
// A group without a major (older offering style) is open to every major.
const groupIndex = (offerings) => {
  const index = new Map();
  for (const offering of offerings) {
    const courseId = id(offering.course);
    for (const row of offering.groups || []) {
      if (!row.day || timeToMinutes(row.startTime) === null || timeToMinutes(row.endTime) === null) continue;
      const key = `${courseId}|${row.type}`;
      if (!index.has(key)) index.set(key, new Map());
      const groups = index.get(key);
      const groupKey = `${row.major || ""}|${row.groupNumber}`;
      if (!groups.has(groupKey)) groups.set(groupKey, { major: row.major || null, groupNumber: row.groupNumber, meetings: [] });
      groups.get(groupKey).meetings.push(meetingOf(row));
    }
  }
  return index;
};

const groupsFor = (index, courseId, component, major) =>
  [...(index.get(`${courseId}|${component}`)?.values() || [])].filter((group) => !group.major || !major || group.major === major);

/**
 * recommendation: output of recommendGroups. forecast: output of forecastDemand (courses
 * carry `students` with studentId, major, probability, and `components`).
 * targetOfferings: next term's offerings with groups (type, major, groupNumber, day,
 * startTime, endTime). slotPairs: [{ start, end }] allowed time pairs.
 * Returns the recommendation with `suggestedSlots` on every ADD row and a `slots` summary.
 */
const suggestSlots = ({ recommendation, forecast, targetOfferings, slotPairs }) => {
  const index = groupIndex(targetOfferings);
  const days = WEEK.filter((day) => [...index.values()].some((groups) =>
    [...groups.values()].some((group) => group.meetings.some((meeting) => meeting.day === day))));
  const candidates = days.flatMap((day) => slotPairs.map(({ start, end }) => meetingOf({ day, startTime: start, endTime: end })));

  // What each student may need next term: courseId -> chance, from the forecast.
  const needsByStudent = new Map();
  const componentsByCourse = new Map();
  for (const course of forecast.courses) {
    componentsByCourse.set(course.courseId, course.components);
    for (const student of course.students || []) {
      if (!needsByStudent.has(student.studentId)) needsByStudent.set(student.studentId, new Map());
      needsByStudent.get(student.studentId).set(course.courseId, student.probability);
    }
  }

  // Busy slots per major: how many existing (and newly placed) groups meet at that time.
  const busy = new Map();
  const markBusy = (major, meeting) => {
    for (const candidate of candidates) {
      if (!overlap(candidate, meeting)) continue;
      for (const m of major ? [major] : MAJORS) {
        const key = `${m}|${candidate.day}|${candidate.startTime}`;
        busy.set(key, (busy.get(key) || 0) + 1);
      }
    }
  };
  for (const groups of index.values()) for (const group of groups.values()) group.meetings.forEach((meeting) => markBusy(group.major, meeting));

  // Groups a student of `major` could join, cached because the same lookups repeat for
  // every candidate slot; the cache is cleared whenever a new group is placed.
  const groupCache = new Map();
  const reachableGroups = (courseId, component, major) => {
    const key = `${courseId}|${component}|${major || ""}`;
    if (!groupCache.has(key)) groupCache.set(key, groupsFor(index, courseId, component, major));
    return groupCache.get(key);
  };
  const courseById = new Map(forecast.courses.map((course) => [course.courseId, course]));

  // Expected students with a clash, and their number, if the new group meets at `meetings`.
  // First the courses whose part would become unreachable for a student of each major
  // (every group they could join overlaps `meetings`), then each student's most likely
  // such course. Usually nothing is blocked, and then no student needs to be visited.
  const clashes = (courseId, component, major, meetings) => {
    const blockedByMajor = new Map();
    const blockedFor = (studentMajor) => {
      if (blockedByMajor.has(studentMajor)) return blockedByMajor.get(studentMajor);
      const blocked = [];
      for (const [otherCourseId, components] of componentsByCourse) {
        for (const otherComponent of components || []) {
          if (otherCourseId === courseId && otherComponent === component) continue;
          const groups = reachableGroups(otherCourseId, otherComponent, studentMajor);
          if (!groups.length) continue; // not offered yet: nothing to clash with
          if (groups.every((group) => group.meetings.some((m) => meetings.some((n) => overlap(m, n))))) blocked.push(otherCourseId);
        }
      }
      blockedByMajor.set(studentMajor, blocked);
      return blocked;
    };

    let expected = 0;
    let students = 0;
    for (const student of courseById.get(courseId)?.students || []) {
      if (major && student.major !== major) continue;
      const blocked = blockedFor(student.major);
      if (!blocked.length) continue;
      const needs = needsByStudent.get(student.studentId);
      let worst = 0;
      for (const otherCourseId of blocked) {
        const chance = needs?.get(otherCourseId);
        if (chance !== undefined) worst = Math.max(worst, otherCourseId === courseId ? 1 : chance);
      }
      if (worst > 0) {
        expected += student.probability * worst;
        students += 1;
      }
    }
    return { expected, students };
  };

  const score = (courseId, component, major, meetings) => {
    const clash = clashes(courseId, component, major, meetings);
    const majors = major ? [major] : MAJORS;
    const load = meetings.reduce((sum, m) => sum + majors.reduce((s, x) => s + (busy.get(`${x}|${m.day}|${m.startTime}`) || 0), 0), 0);
    return { ...clash, load };
  };
  // Expected clashes equal up to rounding count as a tie, so the load decides.
  const better = (a, b) => (Math.abs(a.expected - b.expected) > 1e-9 ? a.expected - b.expected : 0) || a.load - b.load;

  const courses = recommendation.courses.map((course) => ({
    ...course,
    rows: course.rows.map((row) => {
      if (row.status !== "ADD") return row;
      const existing = groupsFor(index, course.courseId, row.component, row.major);
      const meetingsPerWeek = Math.min(days.length, mostCommon(existing.map((group) => group.meetings.length), 1));
      const suggestions = [];
      for (let n = 0; n < row.change; n += 1) {
        // Greedy over meetings: best first slot, then the best slot on another day given it.
        let chosen = [];
        let result = null;
        for (let meeting = 0; meeting < meetingsPerWeek; meeting += 1) {
          let best = null;
          for (const candidate of candidates) {
            if (chosen.some((c) => c.day === candidate.day)) continue;
            const trial = [...chosen, candidate];
            const trialScore = score(course.courseId, row.component, row.major, trial);
            if (!best || better(trialScore, best.score) < 0) best = { slot: candidate, score: trialScore };
          }
          if (!best) break;
          chosen = [...chosen, best.slot];
          result = best.score;
        }
        if (!chosen.length) break;
        chosen.forEach((meeting) => markBusy(row.major, meeting));
        const key = `${course.courseId}|${row.component}`;
        if (!index.has(key)) index.set(key, new Map());
        index.get(key).set(`new|${row.major || ""}|${n}`, { major: row.major || null, groupNumber: null, meetings: chosen });
        groupCache.clear();
        suggestions.push({
          meetings: chosen.map(({ day, startTime, endTime }) => ({ day, startTime, endTime })),
          studentsWithClash: result.students,
          expectedStudentsWithClash: round1(result.expected),
        });
      }
      return { ...row, suggestedSlots: suggestions };
    }),
  }));

  return {
    ...recommendation,
    courses,
    slots: {
      method: SLOTS_VERSION,
      days,
      times: slotPairs.map(({ start, end }) => `${start}-${end}`),
      assumptions: [
        "Slots are the fixed teaching times on the days the next term already uses.",
        "A suggested slot leaves every student who may take the course at least one group of each other course they may need (checked course by course).",
        "Among equally good slots, the one with fewer groups of that major is suggested, then the earliest.",
        "Rooms and instructors are not checked; confirm them in Course Offerings before adding a group.",
      ],
    },
  };
};

module.exports = { SLOTS_VERSION, WEEK, suggestSlots };
