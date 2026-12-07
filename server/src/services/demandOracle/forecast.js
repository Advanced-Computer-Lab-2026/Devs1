// Demand Oracle, step 1: who will need each course in the next term, with a range.
// Pure functions only: every input arrives as plain objects and nothing is written.
// The formulation is written out in docs/demand-oracle-formulation.md.

const { computeRemainingCourses } = require("../remainingCoursesService");
const { semesterForMajor } = require("../curriculumService");
const { distinctGroups } = require("./capacity");
const { REGULAR_SEASONS, id, compareTerms, round2 } = require("./util");

const METHOD_VERSION = "demand-oracle/forecast-1";
const BINDING_PLAN_STATUSES = new Set(["SUBMITTED", "ACCEPTED", "EXIT_EXAM_APPROVED"]);
const COMPONENTS = ["LECTURE", "TUTORIAL", "LAB"];
const ELECTIVES_PER_SEMESTER = 2; // curriculum: Elective I and Elective II
const MIN_ATTEMPTS_FOR_COURSE_RATE = 5;
const REASONS = ["graduation-plan", "retake", "moving-up"];

// Winter and Spring are regular semesters; Summer is not. `currentSemester` is the
// student's semester in the current term, so moving to the next regular term adds one.
const projectedSemester = (currentSemester, currentTerm, targetTerm) => {
  if (!REGULAR_SEASONS.has(targetTerm.season)) return currentSemester;
  if (id(currentTerm) === id(targetTerm)) return currentSemester;
  return currentSemester + 1;
};

// First-attempt pass rate per course, from REGULAR attempts with a result in terms
// strictly before the current term (the current term's results are not known yet).
// Only each student's earliest such attempt of a course counts; a later REGULAR attempt
// of the same course is a retake. `passRateChange` (what-if) adds percentage points to
// every rate, kept within 0-100%.
const RESULT_STATUSES = new Set(["COMPLETED", "FAILED", "UNATTENDED"]);
const firstAttemptPassRates = (records, currentTerm, passRateChange = 0) => {
  const firstAttempts = new Map();
  for (const record of records) {
    if (record.attemptType !== "REGULAR") continue;
    if (!RESULT_STATUSES.has(record.status)) continue;
    if (compareTerms(record.academicTerm, currentTerm) >= 0) continue;
    const key = `${id(record.student)}|${id(record.course)}`;
    const earlier = firstAttempts.get(key);
    if (!earlier || compareTerms(record.academicTerm, earlier.academicTerm) < 0) firstAttempts.set(key, record);
  }
  const byCourse = new Map();
  let passed = 0;
  let total = 0;
  for (const record of firstAttempts.values()) {
    const key = id(record.course);
    const entry = byCourse.get(key) || { passed: 0, attempts: 0 };
    entry.attempts += 1;
    if (record.status === "COMPLETED") entry.passed += 1;
    byCourse.set(key, entry);
    total += 1;
    if (record.status === "COMPLETED") passed += 1;
  }
  const shift = (rate) => (passRateChange ? Math.min(1, Math.max(0, rate + passRateChange / 100)) : rate);
  const overall = shift(total ? passed / total : 1);
  const rateFor = (courseId) => {
    const entry = byCourse.get(courseId);
    if (entry && entry.attempts >= MIN_ATTEMPTS_FOR_COURSE_RATE) {
      return { rate: shift(entry.passed / entry.attempts), attempts: entry.attempts, source: "course" };
    }
    return { rate: overall, attempts: entry?.attempts || 0, source: "overall" };
  };
  return { overall, overallAttempts: total, rateFor };
};

// Exact distribution of a sum of independent Bernoulli(p) variables (Poisson-binomial),
// by dynamic programming: pmf[k] = P(exactly k students). O(n²).
const poissonBinomialPmf = (probabilities) => {
  let pmf = [1];
  for (const p of probabilities) {
    const next = new Array(pmf.length + 1).fill(0);
    for (let k = 0; k < pmf.length; k += 1) {
      next[k] += pmf[k] * (1 - p);
      next[k + 1] += pmf[k] * p;
    }
    pmf = next;
  }
  return pmf;
};

// Smallest k with P(D ≤ k) ≥ q. The tolerance absorbs floating-point rounding.
const quantile = (pmf, q) => {
  let cumulative = 0;
  for (let k = 0; k < pmf.length; k += 1) {
    cumulative += pmf[k];
    if (cumulative >= q - 1e-9) return k;
  }
  return pmf.length - 1;
};


const summarizeDemand = (probabilities) => {
  const pmf = poissonBinomialPmf(probabilities);
  const expected = probabilities.reduce((sum, p) => sum + p, 0);
  const variance = probabilities.reduce((sum, p) => sum + p * (1 - p), 0);
  return {
    expected: round2(expected),
    variance: round2(variance),
    low: quantile(pmf, 0.05),
    high: quantile(pmf, 0.95),
    p75: quantile(pmf, 0.75),
    p90: quantile(pmf, 0.9),
    students: probabilities.length,
    certain: probabilities.filter((p) => p === 1).length,
  };
};

// Groups are counted once even when they meet more than once a week (several rows).
const seatsFor = (offerings) => {
  if (!offerings.length) return null;
  const seats = {};
  for (const component of COMPONENTS) {
    const groups = distinctGroups(offerings, component);
    if (!groups.length) continue;
    seats[component] = {
      groups: groups.length,
      capacity: groups.reduce((sum, group) => sum + group.capacity, 0),
    };
  }
  return seats;
};

// One plan entry per course: where the student's binding graduation plan puts it. A
// student can have several binding plans (one per advisor); as in graduationPlanService,
// only the most recently updated one counts.
const planEntriesFor = (plans) => {
  const latest = plans
    .filter((plan) => BINDING_PLAN_STATUSES.has(plan.status))
    .reduce((best, plan) => (!best || new Date(plan.updatedAt || 0) >= new Date(best.updatedAt || 0) ? plan : best), null);
  const entries = new Map();
  for (const term of latest?.terms || []) {
    for (const course of term.courses || []) {
      entries.set(id(course.course), {
        termId: id(course.academicTerm || term.academicTerm),
        viaExitExam: Boolean(course.viaExitExam),
      });
    }
  }
  return entries;
};

/**
 * dataset: {
 *   currentTerm, targetTerm,                 // { _id, academicYear, season }
 *   courses: [{ _id, code, name, courseType, majors, recommendedSemester, majorSemesters,
 *               offeringSeasons, lectureHours, tutorialHours, labHours, prerequisites: [{ _id, code, name }] }],
 *   students: [{ _id, studentId, fullName, studentType, major, currentSemester }],   // active only
 *   records: [{ student, course, academicTerm: { _id, academicYear, season }, status, grade, creditHours, attemptType }],
 *   plans: [{ student, status, terms: [{ academicTerm, courses: [{ course, academicTerm, viaExitExam }] }] }],
 *   approvedRemovals: [{ student, course }],
 *   offerings: [{ course, publicationStatus, groups: [{ type, maximumCapacity }] }],  // target term only
 * }
 */
// `passRateChange` (step 5, what-if): percentage points added to every pass rate, kept
// within 0-100% (see firstAttemptPassRates). The default 0 leaves the forecast as before.
const forecastDemand = (dataset, { passRateChange = 0 } = {}) => {
  const { currentTerm, targetTerm } = dataset;
  const courseById = new Map(dataset.courses.map((course) => [id(course), course]));

  // Cut-off: nothing from the target term or later is used (no leakage).
  const usableRecords = dataset.records.filter(
    (record) => record.course && record.academicTerm && compareTerms(record.academicTerm, targetTerm) < 0
      && courseById.has(id(record.course))
  ).map((record) => ({ ...record, course: courseById.get(id(record.course)) }));

  const rates = firstAttemptPassRates(usableRecords, currentTerm, passRateChange);
  const recordsByStudent = new Map();
  for (const record of usableRecords) {
    const key = id(record.student);
    if (!recordsByStudent.has(key)) recordsByStudent.set(key, []);
    recordsByStudent.get(key).push(record);
  }
  const plansByStudent = new Map();
  for (const plan of dataset.plans) {
    const key = id(plan.student);
    if (!plansByStudent.has(key)) plansByStudent.set(key, []);
    plansByStudent.get(key).push(plan);
  }
  const removals = new Set(dataset.approvedRemovals.map((removal) => `${id(removal.student)}|${id(removal.course)}`));
  const curriculumByMajor = new Map();
  const curriculumFor = (major) => {
    if (!curriculumByMajor.has(major)) {
      curriculumByMajor.set(major, dataset.courses.filter((course) => (course.majors || []).includes(major)));
    }
    return curriculumByMajor.get(major);
  };
  // Semesters whose curriculum has an elective offered in the target season, per major.
  const electiveSemestersByMajor = new Map();
  const electiveSemestersFor = (major) => {
    if (!electiveSemestersByMajor.has(major)) {
      electiveSemestersByMajor.set(major, new Set(
        curriculumFor(major)
          .filter((course) => course.courseType === "ELECTIVE" && (course.offeringSeasons || []).includes(targetTerm.season))
          .map((course) => semesterForMajor(course, major))
      ));
    }
    return electiveSemestersByMajor.get(major);
  };

  const needs = new Map(); // courseId -> [{ student, reason, probability, uncertainPrerequisites }]
  const addNeed = (courseId, need) => {
    if (!needs.has(courseId)) needs.set(courseId, []);
    needs.get(courseId).push(need);
  };
  const electivePools = new Map(); // semester -> students

  for (const student of dataset.students) {
    const studentKey = id(student);
    const semester = projectedSemester(student.currentSemester, currentTerm, targetTerm);
    const { passedCourseIds, currentCourseIds, remainingCourses } = computeRemainingCourses({
      curriculum: curriculumFor(student.major),
      records: recordsByStudent.get(studentKey) || [],
      major: student.major,
    });
    const planEntries = planEntriesFor(plansByStudent.get(studentKey) || []);
    const hasPlan = planEntries.size > 0;
    const who = {
      studentId: student.studentId,
      fullName: student.fullName,
      studentType: student.studentType,
      major: student.major,
      projectedSemester: semester,
    };

    // A binding plan decides the term of every course it lists, including electives
    // and courses outside the remaining list (an elective is only "remaining" after a
    // failed attempt), as long as the course is not already passed or being taken.
    for (const [courseId, planned] of planEntries) {
      if (planned.termId !== id(targetTerm) || planned.viaExitExam) continue;
      if (!courseById.has(courseId) || passedCourseIds.has(courseId) || currentCourseIds.has(courseId)) continue;
      if (removals.has(`${studentKey}|${courseId}`)) continue;
      addNeed(courseId, { ...who, reason: "graduation-plan", probability: 1, uncertainPrerequisites: [] });
    }

    for (const remaining of remainingCourses) {
      if (planEntries.has(remaining.courseId)) continue; // the plan decides (handled above)
      const course = courseById.get(remaining.courseId);
      if (!(course.offeringSeasons || []).includes(targetTerm.season)) continue;
      if (removals.has(`${studentKey}|${remaining.courseId}`)) continue;
      if (remaining.status === "FAILED" || remaining.status === "UNATTENDED") {
        addNeed(remaining.courseId, { ...who, reason: "retake", probability: 1, uncertainPrerequisites: [] });
        continue;
      }
      const courseSemester = semesterForMajor(course, student.major);
      if (courseSemester === null || courseSemester > semester) continue;
      const prerequisites = (course.prerequisites || []).filter(Boolean);
      if (!prerequisites.every((q) => passedCourseIds.has(id(q)) || currentCourseIds.has(id(q)))) continue;
      // Prerequisites still being taken now: the student needs the course only if they pass.
      const pending = prerequisites
        .filter((q) => !passedCourseIds.has(id(q)))
        .map((q) => ({ code: q.code, ...rates.rateFor(id(q)) }));
      const probability = pending.reduce((p, q) => p * q.rate, 1);
      addNeed(remaining.courseId, {
        ...who,
        reason: "moving-up",
        probability,
        uncertainPrerequisites: pending.map((q) => ({ code: q.code, passRate: round2(q.rate), attempts: q.attempts, source: q.source })),
      });
    }

    // Electives: a pool. Students entering an elective semester need two elective seats;
    // which elective they choose is unknown, so no per-course number is invented.
    // Students with a binding graduation plan are left out: their plan names the courses.
    if (!hasPlan) {
      if (electiveSemestersFor(student.major).has(semester)) {
        if (!electivePools.has(semester)) electivePools.set(semester, []);
        electivePools.get(semester).push(who);
      }
    }
  }

  const offeringsByCourse = new Map();
  for (const offering of dataset.offerings) {
    const key = id(offering.course);
    if (!offeringsByCourse.has(key)) offeringsByCourse.set(key, []);
    offeringsByCourse.get(key).push(offering);
  }

  const courseIds = new Set([...needs.keys(), ...offeringsByCourse.keys()]);
  const courses = [...courseIds]
    .map((courseId) => {
      const course = courseById.get(courseId);
      if (!course) return null;
      // An offered elective nobody must retake is covered by the elective pool below.
      if (course.courseType === "ELECTIVE" && !needs.has(courseId)) return null;
      const list = (needs.get(courseId) || []).sort(
        (a, b) => REASONS.indexOf(a.reason) - REASONS.indexOf(b.reason) || a.studentId.localeCompare(b.studentId)
      );
      const byReason = Object.fromEntries(REASONS.map((reason) => [reason, list.filter((need) => need.reason === reason).length]));
      const byStudentType = {
        NORMAL: list.filter((need) => need.studentType === "NORMAL").length,
        ADVISING: list.filter((need) => need.studentType === "ADVISING").length,
      };
      const offerings = offeringsByCourse.get(courseId) || [];
      return {
        courseId,
        code: course.code,
        name: course.name,
        courseType: course.courseType,
        majors: course.majors || [],
        components: COMPONENTS.filter((component) => (course[`${component.toLowerCase()}Hours`] || 0) > 0),
        demand: summarizeDemand(list.map((need) => need.probability)),
        // Groups are per major, so step 3 plans each major's demand separately.
        demandByMajor: Object.fromEntries(
          [...new Set(list.map((need) => need.major))].sort().map((major) => [
            major,
            summarizeDemand(list.filter((need) => need.major === major).map((need) => need.probability)),
          ])
        ),
        breakdown: { byReason, byStudentType },
        students: list.map((need) => ({ ...need, probability: round2(need.probability) })),
        offered: offerings.length > 0,
        publicationStatuses: [...new Set(offerings.map((offering) => offering.publicationStatus))],
        seats: seatsFor(offerings),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.code.localeCompare(b.code));

  const electiveOfferings = dataset.offerings.filter(
    (offering) => courseById.get(id(offering.course))?.courseType === "ELECTIVE"
  );
  const electives = [...electivePools.entries()]
    .sort(([a], [b]) => a - b)
    .map(([semester, students]) => {
      const pool = electiveOfferings.filter((offering) =>
        students.some((s) => semesterForMajor(courseById.get(id(offering.course)), s.major) === semester)
      );
      return {
        semester,
        students: students.length,
        seatsNeeded: students.length * ELECTIVES_PER_SEMESTER,
        electivesPerStudent: ELECTIVES_PER_SEMESTER,
        offeredCourses: [...new Set(pool.map((offering) => courseById.get(id(offering.course)).code))].sort(),
        lectureSeatsOffered: pool.reduce(
          (sum, offering) => sum + distinctGroups([offering], "LECTURE").reduce((s, g) => s + g.capacity, 0),
          0
        ),
        studentList: students.sort((a, b) => a.studentId.localeCompare(b.studentId)),
      };
    });

  return {
    method: METHOD_VERSION,
    currentTerm: { id: id(currentTerm), academicYear: currentTerm.academicYear, season: currentTerm.season },
    targetTerm: { id: id(targetTerm), academicYear: targetTerm.academicYear, season: targetTerm.season },
    population: {
      students: dataset.students.length,
      NORMAL: dataset.students.filter((s) => s.studentType === "NORMAL").length,
      ADVISING: dataset.students.filter((s) => s.studentType === "ADVISING").length,
    },
    passRates: { overall: round2(rates.overall), overallAttempts: rates.overallAttempts, minimumAttemptsForCourseRate: MIN_ATTEMPTS_FOR_COURSE_RATE },
    courses,
    electives,
    assumptions: [
      "Students continue to the next semester; there is no drop-out data.",
      "A student counts for a course only if every prerequisite is passed or being taken now; a prerequisite being taken now is passed with its historical first-attempt pass rate.",
      "Students are independent of each other when the range is computed.",
      "Electives are a pool of two per student per elective semester; which elective a student picks is not predicted.",
      "Graduation plans that are submitted or accepted decide the term of each course they list.",
    ],
  };
};

module.exports = {
  METHOD_VERSION,
  compareTerms,
  projectedSemester,
  firstAttemptPassRates,
  poissonBinomialPmf,
  quantile,
  summarizeDemand,
  forecastDemand,
};
