// Demand Oracle, step 2 (accuracy backtest). Pure hand-computed checks plus the real API
// against a disposable in-memory MongoDB; never uses Atlas or the evaluation database.
//
// Hand-computed fixture (CS). Terms: W1 = Winter 2024/2025, S1 = Spring 2024/2025,
// W2 = Winter 2025/2026 (today's term). Courses:
//   A (sem 1, Winter)  B (sem 2, Spring, prereq A)  C (sem 3, Winter, prereq B)  D (sem 2, Spring)
// Students today: x and y in semester 3, z in semester 1.
// Records: W1 x A passed, y A failed; S1 x B, x D, y D passed; W2 (in progress) x C, y A, z A.
//
// Cut-off 1, as of W1 -> S1. Enrolled in S1: x, y (semester 2 there). W1 is "in progress"
//   at the cut-off; no earlier results, so every pass rate is 1 (no data).
//   B: x p=1, y p=1 -> B1 2, B2 2 [2-2]; actual 1 (only x). D: B1 2, actual 2.
//   B1: MAE (1+0)/2 = 0.5, WAPE 1/3, bias +1/3. B2 coverage 1/2 (B's range misses 1).
//   No Spring the year before -> B0 null.
// Cut-off 2, as of S1 -> W2. Enrolled in W2: x, y (sem 3), z (sem 1). Pass rates from W1:
//   A 1 of 2 (< 5 attempts -> overall rate 1/2 = 0.5). B has no attempts -> 0.5.
//   A: y retake p=1, z moving-up p=1 -> 2 certain; actual 2.
//   C: x (B in progress) p=0.5 -> B1 1, B2 0.5 [0-1]; actual 1.
//   B0 (W1): A 2, C 0 -> MAE 0.5, WAPE 1/3, bias -1/3.
//   B1: MAE 0. B2: MAE 0.25, WAPE 0.5/3, bias -0.5/3, coverage 1.
const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const { backtestForecast, errorMetrics } = require("../../src/services/demandOracle/backtest");

let passed = 0;
const check = async (label, run) => { await run(); console.log(`PASS ${label}`); passed += 1; };

const term = (_id, academicYear, season) => ({ _id, academicYear, season });
const W1 = term("w1", "2024/2025", "WINTER");
const S1 = term("s1", "2024/2025", "SPRING");
const W2 = term("w2", "2025/2026", "WINTER");
const course = (_id, semester, seasons, prerequisites = []) => ({
  _id, code: `CSEN ${_id}`, name: _id, courseType: "CORE", majors: ["CS"], recommendedSemester: semester,
  offeringSeasons: seasons, lectureHours: 2, tutorialHours: 0, labHours: 0, prerequisites,
});
const A = course("101", 1, ["WINTER"]);
const B = course("201", 2, ["SPRING"], [{ _id: "101", code: "CSEN 101" }]);
const C = course("301", 3, ["WINTER"], [{ _id: "201", code: "CSEN 201" }]);
const D = course("202", 2, ["SPRING"]);
const student = (_id, currentSemester) => ({ _id, studentId: `70-0000${_id}`, fullName: "", studentType: "NORMAL", major: "CS", currentSemester });
const rec = (s, c, t, status) => ({ student: s, course: c._id, academicTerm: t, status, creditHours: 2, attemptType: "REGULAR" });

const buildDataset = () => ({
  currentTerm: W2,
  terms: [W2, S1, W1], // deliberately unordered
  courses: [A, B, C, D],
  students: [student("1", 3), student("2", 3), student("3", 1)],
  records: [
    rec("1", A, W1, "COMPLETED"), rec("2", A, W1, "FAILED"),
    rec("1", B, S1, "COMPLETED"), rec("1", D, S1, "COMPLETED"), rec("2", D, S1, "COMPLETED"),
    rec("1", C, W2, "CURRENT"), rec("2", A, W2, "CURRENT"), rec("3", A, W2, "CURRENT"),
  ],
});

(async () => {
  // ---- Pure ----
  await check("error metrics: MAE, WAPE and bias", () => {
    assert.deepEqual(errorMetrics([{ actual: 1, predicted: 2 }, { actual: 2, predicted: 2 }]), { courses: 2, mae: 0.5, wape: 0.3333, bias: 0.3333 });
    assert.deepEqual(errorMetrics([{ actual: 0, predicted: 1 }]), { courses: 1, mae: 1, wape: null, bias: null });
    assert.equal(errorMetrics([]), null);
  });

  const result = backtestForecast(buildDataset());
  const [first, second] = result.cutoffs;

  await check("two cut-offs, in academic order, each as of the term before its target", () => {
    assert.equal(result.cutoffs.length, 2);
    assert.deepEqual([first.asOfTerm.id, first.targetTerm.id], ["w1", "s1"]);
    assert.deepEqual([second.asOfTerm.id, second.targetTerm.id], ["s1", "w2"]);
  });

  await check("cut-off 1 matches the hand computation", () => {
    assert.equal(first.students, 2);
    assert.equal(first.lastYearTerm, null);
    assert.deepEqual(first.courses.map(({ courseId, ...row }) => row), [
      { code: "CSEN 201", actual: 1, B0: null, B1: 2, B2: { expected: 2, low: 2, high: 2, inRange: false } },
      { code: "CSEN 202", actual: 2, B0: null, B1: 2, B2: { expected: 2, low: 2, high: 2, inRange: true } },
    ]);
    assert.equal(first.models.B0, null);
    assert.deepEqual(first.models.B1, { courses: 2, mae: 0.5, wape: 0.3333, bias: 0.3333 });
    assert.deepEqual(first.models.B2, { courses: 2, mae: 0.5, wape: 0.3333, bias: 0.3333, coverage: 0.5 });
  });

  await check("cut-off 2 matches the hand computation", () => {
    assert.equal(second.students, 3);
    assert.equal(second.lastYearTerm.id, "w1");
    assert.deepEqual(second.courses.map(({ courseId, ...row }) => row), [
      { code: "CSEN 101", actual: 2, B0: 2, B1: 2, B2: { expected: 2, low: 2, high: 2, inRange: true } },
      { code: "CSEN 301", actual: 1, B0: 0, B1: 1, B2: { expected: 0.5, low: 0, high: 1, inRange: true } },
    ]);
    assert.deepEqual(second.models.B0, { courses: 2, mae: 0.5, wape: 0.3333, bias: -0.3333 });
    assert.deepEqual(second.models.B1, { courses: 2, mae: 0, wape: 0, bias: 0 });
    assert.deepEqual(second.models.B2, { courses: 2, mae: 0.25, wape: 0.1667, bias: -0.1667, coverage: 1 });
  });

  await check("summary pools all cut-offs, and compares B0 only where it exists", () => {
    assert.deepEqual(result.summary.allCutoffs.B1, { courses: 4, mae: 0.25, wape: 0.1667, bias: 0.1667 });
    assert.deepEqual(result.summary.allCutoffs.B2, { courses: 4, mae: 0.38, wape: 0.25, bias: 0.0833, coverage: 0.75 });
    assert.equal(result.summary.allCutoffs.B0, null);
    assert.equal(result.summary.withLastYear.cutoffs, 1);
    assert.deepEqual(result.summary.withLastYear.B0, second.models.B0);
  });

  await check("no leakage: results of later terms do not change an earlier cut-off", () => {
    const dataset = buildDataset();
    // y fails D... in a later term, and x's in-progress C becomes FAILED: cut-off 1 must not move.
    dataset.records.find((r) => r.student === "1" && r.course === "301").status = "FAILED";
    dataset.records.push(rec("2", B, W2, "COMPLETED"));
    assert.deepEqual(backtestForecast(dataset).cutoffs[0], first);
  });

  await check("as-of term results are hidden: a grade in the as-of term does not change its cut-off", () => {
    const dataset = buildDataset();
    // Flip x's result in S1 (the as-of term of cut-off 2); the forecast must not see it.
    dataset.records.find((r) => r.student === "1" && r.course === "201").status = "FAILED";
    const changed = backtestForecast(dataset).cutoffs[1];
    assert.deepEqual(changed.courses.find((row) => row.code === "CSEN 301").B2, second.courses.find((row) => row.code === "CSEN 301").B2);
  });

  await check("future terms are never cut-offs, and the input is not modified", () => {
    const dataset = buildDataset();
    const before = JSON.stringify(dataset);
    const withFuture = { ...dataset, terms: [...dataset.terms, term("s2", "2025/2026", "SPRING")] };
    assert.equal(backtestForecast(withFuture).cutoffs.length, 2);
    assert.equal(JSON.stringify(dataset), before);
  });

  await check("B0 uses exactly the previous academic year, never an older one", () => {
    // Move W1 two years back: Winter 2025/2026 has no Winter 2024/2025 to compare with.
    const dataset = buildDataset();
    dataset.terms = dataset.terms.map((t) => (t._id === "w1" ? { ...t, academicYear: "2023/2024" } : t));
    dataset.records = dataset.records.map((r) => (r.academicTerm._id === "w1" ? { ...r, academicTerm: { ...r.academicTerm, academicYear: "2023/2024" } } : r));
    const cutoff = backtestForecast(dataset).cutoffs.find((c) => c.targetTerm.id === "w2");
    assert.equal(cutoff.lastYearTerm, null);
    assert.equal(cutoff.models.B0, null);
  });

  // ---- API ----
  await startDb();
  try {
    const fixture = await seed(); // one term, no academic records
    const app = buildApp();
    const { admin, coordinator, advisor, student1 } = fixture.viewers;
    const get = (url, viewer) => {
      const call = request(app).get(url);
      return viewer ? call.set("Authorization", bearer(viewer)) : call;
    };

    await check("Administrator gets 200; with no past results the backtest is empty, not an error", async () => {
      const response = await get("/api/demand-oracle/backtest", admin);
      assert.equal(response.status, 200);
      assert.equal(response.body.method, "demand-oracle/backtest-1");
      assert.deepEqual(response.body.cutoffs, []);
      assert.equal(response.body.summary.allCutoffs.cutoffs, 0);
      assert.ok(response.body.caveats.length > 0);
    });

    await check("other roles get 403, no token gets 401, unknown parameters get 400", async () => {
      for (const viewer of [coordinator, advisor, student1]) {
        assert.equal((await get("/api/demand-oracle/backtest", viewer)).status, 403, viewer.role);
      }
      assert.equal((await get("/api/demand-oracle/backtest")).status, 401);
      assert.equal((await get("/api/demand-oracle/backtest?from=2024", admin)).status, 400);
    });

    console.log(`\n${passed} checks passed.`);
  } finally {
    await stopDb();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
