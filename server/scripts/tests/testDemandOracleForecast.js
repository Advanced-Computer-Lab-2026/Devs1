// Demand Oracle, step 1 (next-term forecast). Real API and service tests against a
// disposable in-memory MongoDB; never uses Atlas or the evaluation database.
//
// Hand-computed fixture (all fixture students are DMET; the shared seed's CS students
// take none of these courses). Current term: Winter 2026/2027. Target: Spring 2026/2027.
//
//   DMET 301 (sem 3, Winter)               prerequisite of DMET 401
//   DMET 401 (sem 4, Spring, prereq 301)   DMET 402 (sem 4, Spring)
//   DMET 601 (sem 6, Spring)               DMET 403 (sem 4, Winter only)
//   ELEC 401 (elective, sem 4, Spring)
//
// First-attempt pass rate of DMET 301 (REGULAR attempts before Winter 2026/2027):
//   8 alumni (7 passed, 1 failed) + S1 passed + S4 failed = 8 / 10 = 0.8 (10 attempts, so
//   the course's own rate is used). Overall, all courses: 8 / 11 (S4 also failed DMET 402).
//
// Active students, all in semester 3 now, so semester 4 in the target term:
//   S1 advising: passed 301                -> 401 p=1, 402 p=1, elective pool
//   S2 normal:   taking 301 now            -> 401 p=0.8, 402 p=1, elective pool
//   S3 normal:   taking 301 now            -> 401 p=0.8, 402 p=1, elective pool
//   S4 advising: failed 301 and 402, accepted plan puts 601 in Spring 2026/2027
//                -> 402 retake p=1, 601 graduation-plan p=1, no 401 (prerequisite failed),
//                   not in the elective pool (the plan names the courses)
//
//   DMET 401: p = [1, 0.8, 0.8]  E = 2.6, Var = 0.16 + 0.16 = 0.32
//             P(1) = 0.04, P(2) = 0.32, P(3) = 0.64 -> 5th pct 2, 95th pct 3, p75 3, p90 3
//   DMET 402: 4 certain (moving-up 3, retake 1; NORMAL 2, ADVISING 2)
//   DMET 601: 1 certain (graduation-plan)
//   DMET 403, DMET 301: not offered in Spring -> no row
//   Elective pool, semester 4: S1, S2, S3 -> 6 seats; ELEC 401 offers 30 lecture seats
//
// Records dated in Spring 2026/2027 (the target) must change nothing.
const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const GraduationPlan = require("../../src/models/GraduationPlan");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const { loadForecastDataset } = require("../../src/services/demandOracle/dataset");
const {
  forecastDemand, poissonBinomialPmf, quantile, summarizeDemand, projectedSemester,
} = require("../../src/services/demandOracle/forecast");
const { getAcademicHistory } = require("../../src/services/academicHistoryService");

const DAY = 24 * 60 * 60 * 1000;
let passed = 0;
const check = async (label, run) => { await run(); console.log(`PASS ${label}`); passed += 1; };
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} != ${expected}`);
// JSON turns ObjectIds into hex strings, which the forecast treats the same way.
const clone = (value) => JSON.parse(JSON.stringify(value));

const termAt = (academicYear, season, startOffsetDays) => {
  const s = Date.now() + startOffsetDays * DAY;
  const at = (days) => new Date(s + days * DAY);
  return AcademicTerm.create({
    academicYear, season,
    termStartDate: at(0), termEndDate: at(120), teachingStartDate: at(10), teachingEndDate: at(110),
    registrationStartDate: at(-30), registrationEndDate: at(-1), advisingStartDate: at(-10),
    advisingDeadline: at(40), wholeScheduleSwapDeadline: at(50),
  });
};

const seedOracle = async () => {
  const fixture = await seed(); // current term: Winter 2026/2027, started 30 days ago
  const current = fixture.term;
  const pastWinter = await termAt("2025/2026", "WINTER", -400);
  const pastSpring = await termAt("2025/2026", "SPRING", -250);
  const target = await termAt("2026/2027", "SPRING", 100);
  await termAt("2026/2027", "SUMMER", 230); // later than the target: never chosen as "next"

  const course = (code, semester, seasons, extra = {}) => Course.create({
    code, name: `Course ${code}`, courseType: "CORE", majors: ["DMET"], recommendedSemester: semester,
    offeringSeasons: seasons, lectureHours: 2, tutorialHours: 0, labHours: 0, creditHours: 2, ...extra,
  });
  const p1 = await course("DMET 301", 3, ["WINTER"]);
  const c1 = await course("DMET 401", 4, ["SPRING"], { prerequisites: [p1._id], tutorialHours: 2, creditHours: 4 });
  const c2 = await course("DMET 402", 4, ["SPRING"]);
  const c3 = await course("DMET 601", 6, ["SPRING"]);
  const c4 = await course("DMET 403", 4, ["WINTER"]);
  const e1 = await course("ELEC 401", 4, ["SPRING"], { courseType: "ELECTIVE" });

  let n = 0;
  const student = async (studentType, enrollmentStatus = "ACTIVE") => {
    n += 1;
    const user = await User.create({
      username: `oracle${n}`, fullName: `Oracle Student ${n}`, email: `oracle${n}@student.guc.edu.eg`,
      passwordHash: "not-used", role: "STUDENT", accountStatus: "ACTIVE",
    });
    return Student.create({
      user: user._id, studentId: `70-${String(n).padStart(5, "0")}`, studentType, major: "DMET", gpa: 2,
      currentSemester: 3, academicStanding: "GOOD_ACADEMIC_STANDING", enrollmentStatus, studyGroup: "1",
    });
  };
  const record = (s, c, term, status, extra = {}) => AcademicRecord.create({
    student: s._id, course: c._id, academicTerm: term._id, status, creditHours: c.creditHours,
    attemptType: "REGULAR", grade: status === "COMPLETED" ? "B" : status === "FAILED" ? "F" : undefined, ...extra,
  });

  for (let i = 0; i < 8; i += 1) {
    const alumnus = await student("NORMAL", "INACTIVE");
    await record(alumnus, p1, pastWinter, i < 7 ? "COMPLETED" : "FAILED");
  }
  const s1 = await student("ADVISING");
  const s2 = await student("NORMAL");
  const s3 = await student("NORMAL");
  const s4 = await student("ADVISING");
  await record(s1, p1, pastWinter, "COMPLETED");
  await record(s2, p1, current, "CURRENT");
  await record(s3, p1, current, "CURRENT");
  await record(s4, p1, pastWinter, "FAILED");
  await record(s4, c2, pastSpring, "FAILED");
  // Leakage guards: results dated in the target term must be ignored.
  await record(s1, c2, target, "COMPLETED");
  await record(s4, c3, target, "COMPLETED");

  const advisor = await Advisor.findOne();
  await GraduationPlan.create({
    student: s4._id, createdByAdvisor: advisor._id, status: "ACCEPTED",
    terms: [{ academicTerm: target._id, totalCreditHours: 2, courses: [{ course: c3._id, academicTerm: target._id, creditHours: 2 }] }],
  });

  const group = (type, groupNumber, maximumCapacity, extra = {}) => ({
    type, major: "DMET", groupNumber, day: "MONDAY", startTime: "08:15", endTime: "09:45",
    room: "H1", maximumCapacity, assignedStudentCount: 0, ...extra,
  });
  await CourseOffering.create({
    course: c1._id, academicTerm: target._id, publicationStatus: "DRAFT",
    groups: [group("LECTURE", 1, 25), group("LECTURE", 2, 25, { day: "TUESDAY" }), group("TUTORIAL", 1, 25, { lectureGroupNumber: 1, startTime: "10:00", endTime: "11:30", room: "c2.101" })],
  });
  await CourseOffering.create({ course: e1._id, academicTerm: target._id, publicationStatus: "DRAFT", groups: [group("LECTURE", 1, 30)] });

  return { fixture, terms: { current, pastWinter, pastSpring, target }, courses: { p1, c1, c2, c3, c4, e1 }, students: { s1, s2, s3, s4 } };
};

const row = (forecast, code) => forecast.courses.find((course) => course.code === code);

(async () => {
  await startDb();
  try {
    // ---- Pure mathematics ----
    await check("Poisson-binomial pmf sums to 1 and matches the mean and variance formulas", () => {
      const ps = [0.1, 0.35, 0.5, 0.72, 0.9, 1, 0.05, 0.64];
      const pmf = poissonBinomialPmf(ps);
      near(pmf.reduce((s, x) => s + x, 0), 1, "sum");
      const mean = pmf.reduce((s, x, k) => s + k * x, 0);
      const variance = pmf.reduce((s, x, k) => s + (k - mean) ** 2 * x, 0);
      near(mean, ps.reduce((s, p) => s + p, 0), "mean");
      near(variance, ps.reduce((s, p) => s + p * (1 - p), 0), "variance");
      const summary = summarizeDemand(ps);
      assert.ok(summary.low <= summary.expected && summary.expected <= summary.high);
      assert.ok(summary.low >= 0 && summary.high <= ps.length);
      assert.ok(summary.low <= summary.p75 && summary.p75 <= summary.p90 && summary.p90 <= summary.high);
    });

    await check("all certain students collapse the range to one number; no students gives zero", () => {
      assert.deepEqual(summarizeDemand([1, 1, 1, 1]), { expected: 4, variance: 0, low: 4, high: 4, p75: 4, p90: 4, students: 4, certain: 4 });
      assert.deepEqual(summarizeDemand([]), { expected: 0, variance: 0, low: 0, high: 0, p75: 0, p90: 0, students: 0, certain: 0 });
    });

    await check("hand-computed distribution for p = [1, 0.8, 0.8]", () => {
      const pmf = poissonBinomialPmf([1, 0.8, 0.8]);
      [0, 0.04, 0.32, 0.64].forEach((p, k) => near(pmf[k], p, `P(${k})`));
      assert.equal(quantile(pmf, 0.05), 2);
      assert.equal(quantile(pmf, 0.95), 3);
    });

    await check("projected semester: +1 into Winter or Spring, unchanged into Summer", () => {
      const w = { _id: "w", season: "WINTER" };
      assert.equal(projectedSemester(3, w, { _id: "s", season: "SPRING" }), 4);
      assert.equal(projectedSemester(3, w, { _id: "u", season: "SUMMER" }), 3);
    });

    // ---- Service against the database ----
    const data = await seedOracle();
    const dataset = await loadForecastDataset();
    const base = forecastDemand(dataset);

    await check("current and target terms are Winter 2026/2027 and Spring 2026/2027", () => {
      assert.deepEqual([base.currentTerm.season, base.currentTerm.academicYear], ["WINTER", "2026/2027"]);
      assert.deepEqual([base.targetTerm.season, base.targetTerm.academicYear], ["SPRING", "2026/2027"]);
      assert.equal(base.method, "demand-oracle/forecast-1");
    });

    await check("population counts active students only, split by type", () => {
      // 4 oracle students + 3 active students from the shared seed; 8 inactive alumni excluded.
      assert.deepEqual(base.population, { students: 7, NORMAL: 3, ADVISING: 4 });
      // Overall rate covers all courses: DMET 301 (8 of 10) plus S4's failed DMET 402 = 8 of 11.
      assert.deepEqual(base.passRates, { overall: 0.73, overallAttempts: 11, minimumAttemptsForCourseRate: 5 });
    });

    await check("DMET 401 matches the hand-computed forecast and range", () => {
      const c = row(base, "DMET 401");
      assert.deepEqual(c.demand, { expected: 2.6, variance: 0.32, low: 2, high: 3, p75: 3, p90: 3, students: 3, certain: 1 });
      assert.deepEqual(c.breakdown.byReason, { "graduation-plan": 0, retake: 0, "moving-up": 3 });
      assert.deepEqual(c.breakdown.byStudentType, { NORMAL: 2, ADVISING: 1 });
      const s2 = c.students.find((s) => s.studentId === data.students.s2.studentId);
      assert.equal(s2.probability, 0.8);
      assert.deepEqual(s2.uncertainPrerequisites, [{ code: "DMET 301", passRate: 0.8, attempts: 10, source: "course" }]);
      assert.deepEqual(c.components, ["LECTURE", "TUTORIAL"]);
      assert.equal(c.offered, true);
      assert.deepEqual(c.publicationStatuses, ["DRAFT"]);
      assert.deepEqual(c.seats, { LECTURE: { groups: 2, capacity: 50 }, TUTORIAL: { groups: 1, capacity: 25 } });
    });

    await check("DMET 402: three moving up plus one retake, certain", () => {
      const c = row(base, "DMET 402");
      assert.equal(c.demand.expected, 4);
      assert.equal(c.demand.low, 4);
      assert.deepEqual(c.breakdown.byReason, { "graduation-plan": 0, retake: 1, "moving-up": 3 });
      assert.deepEqual(c.breakdown.byStudentType, { NORMAL: 2, ADVISING: 2 });
      assert.equal(c.offered, false);
      assert.equal(c.seats, null);
    });

    await check("DMET 601 comes only from the accepted graduation plan", () => {
      const c = row(base, "DMET 601");
      assert.deepEqual(c.breakdown.byReason, { "graduation-plan": 1, retake: 0, "moving-up": 0 });
      assert.equal(c.students[0].studentId, data.students.s4.studentId);
    });

    await check("courses not offered in the target season, and unneeded electives, have no row", () => {
      assert.equal(row(base, "DMET 403"), undefined);
      assert.equal(row(base, "DMET 301"), undefined);
      assert.equal(row(base, "ELEC 401"), undefined);
    });

    await check("elective pool: two seats per student entering semester 4, plan holders excluded", () => {
      assert.equal(base.electives.length, 1);
      const pool = base.electives[0];
      assert.equal(pool.semester, 4);
      assert.equal(pool.students, 3);
      assert.equal(pool.seatsNeeded, 6);
      assert.deepEqual(pool.offeredCourses, ["ELEC 401"]);
      assert.equal(pool.lectureSeatsOffered, 30);
      assert.ok(!pool.studentList.some((s) => s.studentId === data.students.s4.studentId));
    });

    await check("every course's reasons add up to its counted students, each student once", () => {
      for (const c of base.courses) {
        const total = Object.values(c.breakdown.byReason).reduce((s, x) => s + x, 0);
        assert.equal(total, c.demand.students, c.code);
        assert.equal(c.breakdown.byStudentType.NORMAL + c.breakdown.byStudentType.ADVISING, total, c.code);
        assert.equal(new Set(c.students.map((s) => s.studentId)).size, c.students.length, c.code);
      }
    });

    // ---- Invariants ----
    const termOf = (term) => ({ _id: term._id, academicYear: term.academicYear, season: term.season });
    const expectedByCode = (forecast) => Object.fromEntries(forecast.courses.map((c) => [c.code, c.demand.expected]));

    await check("no leakage: removing every target-term record changes nothing", () => {
      const withoutTarget = { ...clone(dataset), records: dataset.records.filter((r) => String(r.academicTerm._id) !== String(data.terms.target._id)) };
      assert.ok(withoutTarget.records.length < dataset.records.length);
      assert.deepEqual(forecastDemand(withoutTarget), base);
    });

    await check("adding a FAILED record never lowers any course's demand", () => {
      const more = clone(dataset);
      more.records.push({ student: data.students.s1._id, course: data.courses.c2._id, academicTerm: termOf(data.terms.pastSpring), status: "FAILED", grade: "F", creditHours: 2, attemptType: "REGULAR" });
      const before = expectedByCode(base);
      const after = expectedByCode(forecastDemand(more));
      for (const [code, value] of Object.entries(before)) assert.ok((after[code] ?? 0) >= value, code);
    });

    await check("marking a course COMPLETED never raises its demand", () => {
      const more = clone(dataset);
      more.records.push({ student: data.students.s2._id, course: data.courses.c2._id, academicTerm: termOf(data.terms.pastSpring), status: "COMPLETED", grade: "B", creditHours: 2, attemptType: "REGULAR" });
      assert.equal(row(forecastDemand(more), "DMET 402").demand.expected, 3);
    });

    await check("an elective a binding plan puts in the target term is counted for that course", () => {
      const planned = clone(dataset);
      planned.plans[0].terms[0].courses.push({ course: data.courses.e1._id, academicTerm: data.terms.target._id });
      const c = row(forecastDemand(planned), "ELEC 401");
      assert.deepEqual(c.breakdown.byReason, { "graduation-plan": 1, retake: 0, "moving-up": 0 });
      assert.equal(c.students[0].studentId, data.students.s4.studentId);
    });

    await check("between terms, the current term follows the app-wide rule (the upcoming term)", async () => {
      // 10 days before Winter 2026/2027 starts: nothing is in session. Like the rest of the
      // site, the upcoming Winter is current (its CURRENT records live there); Spring is next.
      const gap = new Date(data.terms.current.termStartDate.getTime() - 10 * DAY);
      const between = await loadForecastDataset({ referenceDate: gap });
      assert.deepEqual([between.currentTerm.season, between.currentTerm.academicYear], ["WINTER", "2026/2027"]);
      assert.deepEqual([between.targetTerm.season, between.targetTerm.academicYear], ["SPRING", "2026/2027"]);
    });

    await check("an approved mandatory-course removal drops the retake", () => {
      const more = { ...clone(dataset), approvedRemovals: [{ student: data.students.s4._id, course: data.courses.c2._id }] };
      assert.deepEqual(row(forecastDemand(more), "DMET 402").breakdown.byReason, { "graduation-plan": 0, retake: 0, "moving-up": 3 });
    });

    await check("draft plans and exit-exam courses do not create demand", () => {
      const draft = clone(dataset);
      draft.plans[0].status = "DRAFT";
      assert.equal(row(forecastDemand(draft), "DMET 601"), undefined);
      const exam = clone(dataset);
      exam.plans[0].terms[0].courses[0].viaExitExam = true;
      assert.equal(row(forecastDemand(exam), "DMET 601"), undefined);
    });

    await check("a plan placing a course in another term removes it from the target", () => {
      const moved = clone(dataset);
      moved.plans.push({ student: data.students.s1._id, status: "SUBMITTED", terms: [{ academicTerm: data.terms.current._id, courses: [{ course: data.courses.c2._id, academicTerm: data.terms.current._id }] }] });
      const forecast = forecastDemand(moved);
      assert.equal(row(forecast, "DMET 402").demand.expected, 3);
      assert.equal(forecast.electives[0].students, 2);
    });

    await check("several binding plans: only the most recently updated one counts", () => {
      // s4's accepted plan puts DMET 601 in the target term. A newer plan from another
      // advisor moves it to the current term, so it leaves the target, whatever the order.
      const newer = { student: data.students.s4._id, status: "SUBMITTED", updatedAt: "2099-01-01T00:00:00.000Z",
        terms: [{ academicTerm: data.terms.current._id, courses: [{ course: data.courses.c3._id, academicTerm: data.terms.current._id }] }] };
      for (const order of ["after", "before"]) {
        const plans = clone(dataset);
        plans.plans = order === "after" ? [...plans.plans, newer] : [newer, ...plans.plans];
        assert.equal(row(forecastDemand(plans), "DMET 601"), undefined, order);
      }
      const older = clone(dataset);
      older.plans = [{ ...newer, updatedAt: "2000-01-01T00:00:00.000Z" }, ...older.plans];
      assert.equal(row(forecastDemand(older), "DMET 601").demand.expected, 1);
    });

    await check("a later REGULAR retake is not counted as a first attempt", () => {
      // DMET 301 first attempts: 8 passed of 10. s4 failed it in the past Winter; a REGULAR
      // retake passed in the past Spring must leave the rate at 8 / 10, not 9 / 11.
      const retake = clone(dataset);
      retake.records.push({ student: data.students.s4._id, course: data.courses.p1._id, academicTerm: termOf(data.terms.pastSpring), status: "COMPLETED", grade: "B", creditHours: 2, attemptType: "REGULAR" });
      const s2 = row(forecastDemand(retake), "DMET 401").students.find((s) => s.studentId === data.students.s2.studentId);
      assert.deepEqual(s2.uncertainPrerequisites, [{ code: "DMET 301", passRate: 0.8, attempts: 10, source: "course" }]);
    });

    await check("same inputs give the same output", () => {
      assert.deepEqual(forecastDemand(clone(dataset)), base);
    });

    // ---- Regression: academic history uses the same remaining-course helper ----
    // Step 5 (what-if). DMET 301's rate 0.8 moves to 0.5 at -30 points and to 1 (kept at
    // 100%) at +30: DMET 401 p = [1, 0.5, 0.5] -> E = 2.0; p = [1, 1, 1] -> E = 3.
    await check("what-if pass rate: hand-computed DMET 401, clamped at 100%, certain rows untouched", () => {
      assert.deepEqual(forecastDemand(clone(dataset), { passRateChange: 0 }), forecastDemand(clone(dataset)));
      const lower = forecastDemand(clone(dataset), { passRateChange: -30 });
      near(row(lower, "DMET 401").demand.expected, 2.0, "E at -30");
      assert.equal(row(lower, "DMET 401").students.find((s) => s.studentId === data.students.s2.studentId).probability, 0.5);
      const higher = forecastDemand(clone(dataset), { passRateChange: 30 });
      assert.deepEqual([row(higher, "DMET 401").demand.expected, row(higher, "DMET 401").demand.low, row(higher, "DMET 401").demand.high], [3, 3, 3]);
      for (const changed of [lower, higher]) {
        assert.equal(row(changed, "DMET 402").demand.expected, 4); // retake + certain moving-up
        assert.equal(row(changed, "DMET 601").demand.expected, 1); // graduation plan
      }
    });

    await check("what-if pass rate: a higher rate never lowers any course's demand", () => {
      const at = (change) => new Map(forecastDemand(clone(dataset), { passRateChange: change }).courses.map((c) => [c.code, c.demand.expected]));
      const [down, same, up] = [at(-10), at(0), at(10)];
      for (const [code, expected] of same) {
        assert.ok((down.get(code) ?? 0) <= expected + 1e-9 && expected <= (up.get(code) ?? 0) + 1e-9, code);
      }
    });

    await check("academic history remaining courses are unchanged by the shared helper", async () => {
      const history = await getAcademicHistory({ role: "COORDINATOR" }, data.students.s4.studentId);
      assert.deepEqual(history.remainingCourses.map((c) => [c.code, c.status, c.prerequisitesMet]), [
        ["DMET 301", "FAILED", true],
        ["DMET 401", "NOT_TAKEN", false],
        ["DMET 402", "FAILED", true],
        ["DMET 403", "NOT_TAKEN", true],
        // DMET 601 has a COMPLETED record (dated in the target term): history shows all records.
      ]);
      assert.equal(history.totals.remainingCourses, 4);
    });

    // ---- API: route -> auth -> role -> Joi -> service ----
    const app = buildApp();
    const { admin, coordinator, advisor, student1 } = data.fixture.viewers;
    const get = (url, viewer) => {
      const call = request(app).get(url);
      return viewer ? call.set("Authorization", bearer(viewer)) : call;
    };

    await check("Administrator gets the forecast (200), and nothing is written", async () => {
      const models = [AcademicRecord, AcademicTerm, Course, CourseOffering, GraduationPlan, MandatoryCourseRemovalRequest, Student, User];
      const countsBefore = await Promise.all(models.map((m) => m.countDocuments()));
      const response = await get("/api/demand-oracle/forecast", admin);
      assert.equal(response.status, 200);
      assert.equal(response.body.targetTerm.season, "SPRING");
      assert.equal(response.body.courses.find((c) => c.code === "DMET 401").demand.expected, 2.6);
      assert.ok(response.body.generatedAt);
      assert.deepEqual(await Promise.all(models.map((m) => m.countDocuments())), countsBefore);
    });

    // Step 3 (group counts) on the same fixture. DMET 401 next term: DMET lectures 1 and 2
    // (25 seats each), tutorial 1 (25). Demand p90 = 3 -> 1 lecture needed (have 2), 1
    // tutorial (have 1). DMET 402 has no group anywhere for its course; the usual lecture
    // size across offerings is 10 (the shared seed's ten 10-seat lectures) -> 4 / 10 = 1 to add.
    await check("group recommendations at the default 90% level match the hand computation", async () => {
      const response = await get("/api/demand-oracle/recommendations", admin);
      assert.equal(response.status, 200);
      assert.equal(response.body.level, "p90");
      const rows = (code) => response.body.courses.find((c) => c.code === code).rows;
      assert.deepEqual(rows("DMET 401").map((r) => [r.component, r.major, r.existing.groups, r.recommendedGroups, r.status]), [
        ["LECTURE", "DMET", 2, 1, "MORE_THAN_NEEDED"],
        ["TUTORIAL", "DMET", 1, 1, "ENOUGH"],
      ]);
      const lecture402 = rows("DMET 402")[0];
      assert.deepEqual(lecture402.groupSize, { seats: 10, source: "usual lecture size" });
      assert.deepEqual([lecture402.recommendedGroups, lecture402.change, lecture402.status], [1, 1, "ADD"]);
    });

    // Step 4. Next term teaches on Monday and Tuesday. DMET 401's only tutorial group meets
    // Monday 10:00, so a DMET 402 lecture there would block it for students taking both.
    await check("suggested slots: one clash-free slot for the group to add, on a day in use", async () => {
      const response = await get("/api/demand-oracle/recommendations", admin);
      assert.ok(["MONDAY", "TUESDAY"].every((day) => response.body.slots.days.includes(day)));
      assert.equal(response.body.slots.times.length, 5);
      const [suggestion] = response.body.courses.find((c) => c.code === "DMET 402").rows[0].suggestedSlots;
      assert.equal(suggestion.meetings.length, 1);
      assert.ok(response.body.slots.days.includes(suggestion.meetings[0].day));
      assert.notDeepEqual(suggestion.meetings[0], { day: "MONDAY", startTime: "10:00", endTime: "11:30" });
      assert.equal(suggestion.studentsWithClash, 0);
      const enough = response.body.courses.find((c) => c.code === "DMET 401").rows;
      assert.ok(enough.every((r) => r.suggestedSlots === undefined));
    });

    await check("recommendations: level is validated, other roles are refused", async () => {
      assert.equal((await get("/api/demand-oracle/recommendations?level=mean", admin)).body.level, "mean");
      const bad = await get("/api/demand-oracle/recommendations?level=p99", admin);
      assert.equal(bad.status, 400);
      assert.equal(bad.body.errors[0].message, "Level must be mean, p75 or p90.");
      assert.equal((await get("/api/demand-oracle/recommendations?level=p90&x=1", admin)).status, 400);
      for (const viewer of [coordinator, advisor, student1]) {
        assert.equal((await get("/api/demand-oracle/recommendations", viewer)).status, 403, viewer.role);
      }
    });

    await check("what-if API: pass rate -30 at the Average level changes DMET 401 only as computed", async () => {
      const response = await get("/api/demand-oracle/what-if?level=mean&passRateChange=-30", admin);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.changes, { passRateChange: -30, groupSizes: {} });
      const lecture = response.body.rows.find((r) => r.code === "DMET 401" && r.component === "LECTURE");
      assert.deepEqual([lecture.students, lecture.groups], [{ before: 2.6, after: 2, change: -0.6 }, { before: 1, after: 1, change: 0 }]);
      assert.equal(response.body.rows.some((r) => r.code === "DMET 402" || r.code === "DMET 601"), false);
      assert.ok(response.body.unchangedRows > 0);
    });

    await check("what-if API: lecture size 1 needs one group per student", async () => {
      const response = await get("/api/demand-oracle/what-if?lectureSize=1", admin);
      const lecture402 = response.body.rows.find((r) => r.code === "DMET 402" && r.component === "LECTURE");
      assert.deepEqual([lecture402.groups.before, lecture402.groups.after, lecture402.groups.change, lecture402.status], [1, 4, 3, "ADD"]);
      assert.deepEqual(lecture402.groupSize, { before: 10, after: 1 });
      assert.ok(response.body.totals.after.groupsToAdd > response.body.totals.before.groupsToAdd);
    });

    await check("what-if API: changes are validated, other roles refused, nothing written", async () => {
      const message = async (query) => (await get(`/api/demand-oracle/what-if${query}`, admin)).body.errors?.[0]?.message;
      assert.equal(await message(""), "Choose at least one change: a pass rate change or a group size.");
      assert.equal(await message("?passRateChange=0"), "Choose at least one change: a pass rate change or a group size.");
      assert.equal(await message("?passRateChange=31"), "Pass rate change must be between -30 and +30 points.");
      assert.equal(await message("?passRateChange=2.5"), "Pass rate change must be a whole number of percentage points.");
      assert.equal(await message("?lectureSize=0"), "Lecture group size must be between 1 and 500 seats.");
      assert.equal(await message("?labSize=abc"), "Lab group size must be a whole number of seats.");
      assert.equal((await get("/api/demand-oracle/what-if?passRateChange=5&term=x", admin)).status, 400);
      for (const viewer of [coordinator, advisor, student1]) {
        assert.equal((await get("/api/demand-oracle/what-if?passRateChange=5", viewer)).status, 403, viewer.role);
      }
      assert.equal((await get("/api/demand-oracle/what-if?passRateChange=5")).status, 401);
      const models = [CourseOffering, AcademicRecord, Student, GraduationPlan];
      const before = await Promise.all(models.map((m) => m.countDocuments()));
      assert.equal((await get("/api/demand-oracle/what-if?passRateChange=-10&tutorialSize=5", admin)).status, 200);
      assert.deepEqual(await Promise.all(models.map((m) => m.countDocuments())), before);
    });

    await check("other roles get 403, no token gets 401", async () => {
      for (const viewer of [coordinator, advisor, student1]) {
        assert.equal((await get("/api/demand-oracle/forecast", viewer)).status, 403, viewer.role);
      }
      assert.equal((await get("/api/demand-oracle/forecast")).status, 401);
    });

    await check("unknown query parameters are rejected with 400", async () => {
      const response = await get("/api/demand-oracle/forecast?term=abc", admin);
      assert.equal(response.status, 400);
      assert.equal(response.body.errors[0].field, "term");
    });

    await check("404 when no term after the current one exists", async () => {
      await AcademicTerm.deleteMany({ termStartDate: { $gt: data.terms.current.termStartDate } });
      const response = await get("/api/demand-oracle/forecast", admin);
      assert.equal(response.status, 404);
      assert.match(response.body.message, /No academic term after Winter 2026\/2027/);
    });

    console.log(`\n${passed} checks passed.`);
  } finally {
    await stopDb();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
