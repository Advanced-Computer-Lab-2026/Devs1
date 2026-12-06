// Demand Oracle, step 2: how accurate would the forecast have been in past terms?
// Pure functions only. For every past term T that has results, the forecast is rerun
// "as of" the term before T, using only what was known then, and compared with who
// actually took each course in T (REGULAR academic records of T). Never shuffled across
// time: each cut-off only sees terms strictly before its target.

const { forecastDemand, compareTerms } = require("./forecast");

const BACKTEST_VERSION = "demand-oracle/backtest-1";
const REGULAR_SEASONS = new Set(["WINTER", "SPRING"]);

const id = (value) => String(value?._id ?? value);
const round2 = (value) => Math.round(value * 100) / 100;
const round4 = (value) => Math.round(value * 10000) / 10000;
const termSummary = (term) => ({ id: id(term), academicYear: term.academicYear, season: term.season });

// MAE = mean |predicted - actual|; WAPE = Σ|error| / Σ actual; bias = Σ error / Σ actual
// (positive = over-forecast). WAPE and bias are null when nobody took any course.
const errorMetrics = (pairs) => {
  if (!pairs.length) return null;
  const totalActual = pairs.reduce((sum, p) => sum + p.actual, 0);
  const absolute = pairs.reduce((sum, p) => sum + Math.abs(p.predicted - p.actual), 0);
  const signed = pairs.reduce((sum, p) => sum + (p.predicted - p.actual), 0);
  return {
    courses: pairs.length,
    mae: round2(absolute / pairs.length),
    wape: totalActual ? round4(absolute / totalActual) : null,
    bias: totalActual ? round4(signed / totalActual) : null,
  };
};

const modelPairs = (rows, model) =>
  rows.filter((row) => row[model] !== null).map((row) => ({
    actual: row.actual,
    predicted: model === "B2" ? row.B2.expected : row[model],
  }));

const summarizeModels = (rows, hasB0) => ({
  B0: hasB0 ? errorMetrics(modelPairs(rows, "B0")) : null,
  B1: errorMetrics(modelPairs(rows, "B1")),
  B2: rows.length
    ? { ...errorMetrics(modelPairs(rows, "B2")), coverage: round4(rows.filter((row) => row.B2.inRange).length / rows.length) }
    : null,
});

/**
 * One cut-off. `terms` are all terms in academic order; `asOf` is the term just before
 * `target`; `currentTerm` is today's term (students' `currentSemester` belongs to it).
 */
const backtestCutoff = ({ terms, courses, students, records, currentTerm, asOf, target }) => {
  const targetId = id(target);
  const asOfId = id(asOf);
  const courseById = new Map(courses.map((course) => [id(course), course]));

  // A student's semester in a past term: today's semester minus the regular terms since.
  const regularTermsAfterTarget = terms.filter(
    (term) => REGULAR_SEASONS.has(term.season) && compareTerms(term, target) > 0 && compareTerms(term, currentTerm) <= 0
  ).length;

  // Population: the students who actually studied in the target term. Drop-out is not
  // modelled, so the backtest measures which courses enrolled students need.
  const targetRecords = records.filter((record) => id(record.academicTerm) === targetId && record.attemptType === "REGULAR");
  const enrolled = new Set(targetRecords.map((record) => id(record.student)));
  let excludedStudents = 0;
  const population = [];
  for (const student of students) {
    if (!enrolled.has(id(student))) continue;
    const semesterInTarget = student.currentSemester - regularTermsAfterTarget;
    if (semesterInTarget < 1) {
      excludedStudents += 1; // records disagree with the stored semester; not guessed
      continue;
    }
    // forecastDemand adds one semester when moving into a regular term.
    population.push({ ...student, currentSemester: REGULAR_SEASONS.has(target.season) ? semesterInTarget - 1 : semesterInTarget });
  }
  const populationIds = new Set(population.map((student) => id(student)));

  // What was known at the cut-off: results before the as-of term, and the as-of term's
  // courses still in progress (their grades and makeups came later).
  const visible = records
    .filter((record) => compareTerms(record.academicTerm, target) < 0)
    .filter((record) => !(id(record.academicTerm) === asOfId && record.attemptType !== "REGULAR"))
    .map((record) => (id(record.academicTerm) === asOfId ? { ...record, status: "CURRENT", grade: undefined } : record));

  const forecast = forecastDemand({
    currentTerm: asOf,
    targetTerm: target,
    courses,
    students: population,
    records: visible,
    // Plans and removals carry no reliable decision date, so they are left out rather
    // than risk using a decision made after the cut-off.
    plans: [],
    approvedRemovals: [],
    offerings: [],
  });

  // B0: who took the course in the same season exactly one academic year earlier. Only
  // used when that term exists and has results; otherwise B0 is not scored.
  const [startYear] = target.academicYear.split("/").map(Number);
  const previousYear = `${startYear - 1}/${startYear}`;
  const lastYear = terms.find(
    (term) => term.season === target.season && term.academicYear === previousYear
      && records.some((record) => id(record.academicTerm) === id(term) && record.attemptType === "REGULAR")
  );
  const countStudents = (termId, filter = () => true) => {
    const byCourse = new Map();
    for (const record of records) {
      if (id(record.academicTerm) !== termId || record.attemptType !== "REGULAR" || !filter(record)) continue;
      const key = id(record.course);
      if (!byCourse.has(key)) byCourse.set(key, new Set());
      byCourse.get(key).add(id(record.student));
    }
    return new Map([...byCourse].map(([key, set]) => [key, set.size]));
  };
  const actualByCourse = countStudents(targetId, (record) => populationIds.has(id(record.student)));
  const lastYearByCourse = lastYear ? countStudents(id(lastYear)) : new Map();
  const forecastByCourse = new Map(forecast.courses.map((row) => [row.courseId, row]));

  // Electives are forecast as a pool, so they are compared as a pool, not per course.
  const isElective = (courseId) => courseById.get(courseId)?.courseType === "ELECTIVE";
  const courseIds = new Set(
    [...actualByCourse.keys(), ...forecastByCourse.keys(), ...lastYearByCourse.keys()].filter(
      (courseId) => courseById.has(courseId) && !isElective(courseId)
    )
  );
  const rows = [...courseIds]
    .map((courseId) => {
      const predicted = forecastByCourse.get(courseId)?.demand;
      const actual = actualByCourse.get(courseId) || 0;
      const B2 = predicted
        ? { expected: predicted.expected, low: predicted.low, high: predicted.high }
        : { expected: 0, low: 0, high: 0 };
      return {
        courseId,
        code: courseById.get(courseId).code,
        actual,
        B0: lastYear ? lastYearByCourse.get(courseId) || 0 : null,
        B1: predicted ? predicted.students : 0,
        B2: { ...B2, inRange: B2.low <= actual && actual <= B2.high },
      };
    })
    .filter((row) => row.actual || row.B1 || row.B0)
    .sort((a, b) => a.code.localeCompare(b.code));

  const actualElectiveSeats = [...actualByCourse].filter(([courseId]) => isElective(courseId)).reduce((sum, [, n]) => sum + n, 0);

  return {
    asOfTerm: termSummary(asOf),
    targetTerm: termSummary(target),
    lastYearTerm: lastYear ? termSummary(lastYear) : null,
    students: population.length,
    excludedStudents,
    models: summarizeModels(rows, Boolean(lastYear)),
    electives: {
      predictedSeats: forecast.electives.reduce((sum, pool) => sum + pool.seatsNeeded, 0),
      actualSeats: actualElectiveSeats,
    },
    courses: rows,
  };
};

/**
 * dataset: { currentTerm, terms, courses, students (all, any status), records }
 * Every term up to and including the current one that has REGULAR results and a
 * term before it becomes a cut-off.
 */
const backtestForecast = (dataset) => {
  const terms = [...dataset.terms].sort(compareTerms);
  const termsWithResults = new Set(
    dataset.records.filter((record) => record.attemptType === "REGULAR").map((record) => id(record.academicTerm))
  );
  const cutoffs = [];
  terms.forEach((target, index) => {
    if (index === 0 || compareTerms(target, dataset.currentTerm) > 0 || !termsWithResults.has(id(target))) return;
    cutoffs.push(backtestCutoff({ ...dataset, terms, asOf: terms[index - 1], target }));
  });

  const allRows = cutoffs.flatMap((cutoff) => cutoff.courses);
  const comparable = cutoffs.filter((cutoff) => cutoff.lastYearTerm);
  return {
    method: BACKTEST_VERSION,
    models: {
      B0: "Same season last year: students who took the course then.",
      B1: "Oracle rule, every counted student certain (count of students).",
      B2: "Oracle forecast with pass-rate probabilities (expected value, 90% range).",
    },
    currentTerm: termSummary(dataset.currentTerm),
    summary: {
      allCutoffs: { cutoffs: cutoffs.length, ...summarizeModels(allRows, false) },
      // B0 only exists where last year's same-season term exists; compare like with like.
      withLastYear: { cutoffs: comparable.length, ...summarizeModels(comparable.flatMap((cutoff) => cutoff.courses), true) },
    },
    cutoffs,
    caveats: [
      "Actual demand is taken from the academic records of each term (who took each course); schedules exist for too few terms.",
      "Only students who studied in the target term are forecast, so drop-out is not measured.",
      "A student's semester in a past term is today's semester minus the regular terms since then.",
      "Graduation plans and course removals are left out because their decision dates are not recorded.",
      "Samples are small, so a few students change the percentages a lot.",
    ],
  };
};

module.exports = { BACKTEST_VERSION, errorMetrics, backtestCutoff, backtestForecast };
