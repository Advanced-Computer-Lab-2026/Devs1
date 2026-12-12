// Extra feature: GPA what-if / probation escape simulator.
// Run: node scripts/tests/testGpaWhatIf.js (uses a disposable in-memory MongoDB).
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "isolated-gpa-what-if-test";
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const AcademicRecord = require("../../src/models/AcademicRecord");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Schedule = require("../../src/models/Schedule");
const { worstGradeForGoodStanding, GRADES_WORST_FIRST } = require("../../src/services/gpaWhatIfService");

const app = express();
app.use(express.json());
app.use("/api/advising-students", require("../../src/routes/advisingStudentRoutes"));

const BASE = "/api/advising-students";
const tokenFor = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET);

(async () => {
  const db = await MongoMemoryServer.create();
  try {
    await mongoose.connect(db.getUri(), { dbName: "gpa-what-if-test" });

    const term = (academicYear, season, start, end) => AcademicTerm.create({
      academicYear, season, termStartDate: start, termEndDate: end,
      teachingStartDate: start, teachingEndDate: end,
      registrationStartDate: start, registrationEndDate: end,
      advisingDeadline: end, wholeScheduleSwapDeadline: end,
    });
    const past = await term("2024/2025", "WINTER", "2024-10-01", "2025-01-30");
    const now = await term("2024/2025", "SPRING", "2025-02-01", "2025-06-30");

    const course = (code, creditHours, majors = ["CS"], extra = {}) => Course.create({
      code, name: `Course ${code}`, courseType: "CORE", creditHours, lectureHours: creditHours, majors, ...extra,
    });
    const [c1, c2, c3, c4, c5, dmetOnly, prior1, prior2] = await Promise.all([
      course("CSEN 101", 2), course("CSEN 102", 2), course("CSEN 103", 2),
      course("CSEN 104", 2), course("CSEN 105", 8), course("DMET 101", 2, ["DMET"]),
      course("CSEN 001", 2, ["CS"], { recommendedSemester: 1 }),
      course("CSEN 002", 2, ["CS"], { recommendedSemester: 2 }),
    ]);

    let n = 0;
    const user = (role) => {
      n += 1;
      return User.create({
        username: `user${n}`, fullName: `User ${n}`, email: `user${n}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "x", role,
      });
    };
    const student = async (type, records, extraProfile = {}) => {
      const account = await user("STUDENT");
      const profile = await Student.create({
        user: account._id, studentId: `61-${String(n).padStart(5, "0")}`, studentType: type,
        major: "CS", gpa: 4, currentSemester: 3, academicStanding: "PROBATION", ...extraProfile,
      });
      if (records.length) {
        await AcademicRecord.create(records.map(([c, status, grade, academicTerm = past]) => ({
          student: profile._id, course: c._id, academicTerm: academicTerm._id, status, grade, creditHours: c.creditHours,
        })));
      }
      return { account, profile, token: tokenFor(account) };
    };
    const makeStandardSchedule = (profile, coursesForSchedule, status = "PROCESSED") => Schedule.create({
      student: profile._id,
      academicTerm: now._id,
      scheduleType: "STANDARD",
      status,
      standardScheduleTemplate: new mongoose.Types.ObjectId(),
      entries: coursesForSchedule.map((c) => ({
        course: c._id,
        courseOffering: new mongoose.Types.ObjectId(),
        creditHours: c.creditHours,
      })),
      registeredCreditHours: coursesForSchedule.reduce((sum, c) => sum + c.creditHours, 0),
    });

    // Probation student: F and C in the past (GPA 4.00), two courses in progress.
    const probation = await student("ADVISING", [
      [c1, "FAILED", "F"], [c2, "COMPLETED", "C"],
      [c3, "CURRENT", undefined, now], [c4, "CURRENT", undefined, now],
    ]);
    // No way out this term: 12 failed hours and only 2 in progress.
    const hopeless = await student("ADVISING", [
      [c1, "FAILED", "F"], [c2, "FAILED", "F"], [c5, "FAILED", "F"], [c3, "CURRENT", undefined, now],
    ]);
    // Exactly on the 3.70 line, nothing in progress.
    const boundary = await student("ADVISING", [[c1, "COMPLETED", "D+"]]);
    const normal = await student("NORMAL", [[c1, "COMPLETED", "B"], [c2, "CURRENT", undefined, now]]);
    const normalScheduleWithHistory = await student("NORMAL", [[c1, "COMPLETED", "B"]], { gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING" });
    await makeStandardSchedule(normalScheduleWithHistory.profile, [c2, c3]);
    const normalNoRecordsSem3 = await student("NORMAL", [], { gpa: 3.8, currentSemester: 3, academicStanding: "PROBATION" });
    await makeStandardSchedule(normalNoRecordsSem3.profile, [c2, c3]);
    const normalNoRecordsSem1 = await student("NORMAL", [], { gpa: 1, currentSemester: 1, academicStanding: "GOOD_ACADEMIC_STANDING" });
    await makeStandardSchedule(normalNoRecordsSem1.profile, [c2, c3]);
    const normalDraftSchedule = await student("NORMAL", [], { gpa: 2, currentSemester: 3, academicStanding: "GOOD_ACADEMIC_STANDING" });
    await makeStandardSchedule(normalDraftSchedule.profile, [c2, c3], "DRAFT");

    const advisorUser = await user("ADVISOR");
    await Advisor.create({ user: advisorUser._id, advisingSystemStatus: "ACTIVE" });
    const removedAdvisorUser = await user("ADVISOR");
    await Advisor.create({ user: removedAdvisorUser._id, advisingSystemStatus: "REMOVED" });
    const coordinator = await user("COORDINATOR");
    const admin = await user("ADMINISTRATOR");

    const recordCount = await AcademicRecord.countDocuments();
    const studentSnapshot = JSON.stringify(await Student.find().sort({ _id: 1 }).lean());

    const me = (token, body = {}) => request(app).post(`${BASE}/me/gpa-what-if`).set("Authorization", `Bearer ${token}`).send(body);
    const staff = (account, id, body = {}) => request(app).post(`${BASE}/${id}/gpa-what-if`).set("Authorization", `Bearer ${tokenFor(account)}`).send(body);
    const byCode = (body, code) => body.courses.find((item) => item.code === code);

    // 1. Projection and per-course worst grade (hand-computed).
    // With only c3 set (c4 still unset), c3 waits for c4 ("PENDING"), while c4
    // has every other course set so its exact threshold is computed.
    let res = await me(probation.token, { hypotheticals: [{ courseId: String(c3._id), grade: "A" }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.current.gpa, 4);
    assert.equal(res.body.current.academicStanding, "PROBATION");
    assert.equal(res.body.projected.gpa, 3); // (10 + 6 + 2) / 6
    assert.equal(res.body.projected.academicStanding, "GOOD_ACADEMIC_STANDING");
    assert.equal(res.body.projected.plannedCourseCount, 1);
    assert.equal(res.body.projected.totalCourseCount, 2);
    assert.equal(res.body.projected.delta, -1);
    assert.equal(res.body.courses.length, 2);
    assert.equal(byCode(res.body, "CSEN 103").source, "CURRENT");
    assert.equal(byCode(res.body, "CSEN 103").hypotheticalGrade, "A");
    assert.equal(byCode(res.body, "CSEN 103").worstGradeToStayGood, "PENDING");
    assert.equal(byCode(res.body, "CSEN 104").worstGradeToStayGood, "ANY"); // even F gives 3.50
    assert.equal(res.body.escapePlan.reachable, true);
    assert.equal(res.body.escapePlan.uniformWorstGrade, "C-"); // C-=3.65, D+=3.85
    assert.match(res.body.escapePlan.message, /C- or better in every course/);
    assert.equal(res.body.threshold, 3.7);
    // With both current courses set, both rows return exact thresholds.
    res = await me(probation.token, {
      hypotheticals: [
        { courseId: String(c3._id), grade: "A" },
        { courseId: String(c4._id), grade: "B" },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.projected.gpa, 2.75); // (10 + 6 + 2 + 4) / 8
    assert.equal(byCode(res.body, "CSEN 103").worstGradeToStayGood, "D"); // D=3.50, F=3.75
    assert.equal(byCode(res.body, "CSEN 104").worstGradeToStayGood, "ANY"); // F=3.50
    console.log("PASS projects the GPA and the worst grade per course that keeps good standing");

    // 2. Without planned grades ({} or { hypotheticals: [] } sent by the UI), the projection equals the current GPA
    // and multi-course rows show PENDING rather than silently dropping unset courses.
    res = await me(probation.token);
    assert.equal(res.status, 200);
    assert.equal(res.body.projected.gpa, 4);
    assert.equal(res.body.projected.delta, 0);
    assert(res.body.courses.every((item) => item.hypotheticalGrade === null));
    assert(res.body.courses.every((item) => item.worstGradeToStayGood === "PENDING"));
    const emptyArrayRes = await me(probation.token, { hypotheticals: [] });
    assert.equal(emptyArrayRes.status, 200, JSON.stringify(emptyArrayRes.body));
    assert.equal(emptyArrayRes.body.projected.gpa, 4);
    assert.equal(emptyArrayRes.body.courses.length, 2);
    console.log("PASS an empty plan ({} or []) leaves the projection at the current GPA");

    // 3. A planned retake replaces the earlier F, as a real retake would.
    res = await me(probation.token, { hypotheticals: [{ courseId: String(c1._id), grade: "A" }] });
    assert.equal(res.status, 200);
    const retake = byCode(res.body, "CSEN 101");
    assert.equal(retake.source, "RETAKE");
    assert.equal(retake.previousGrade, "F");
    assert.equal(res.body.projected.gpa, 2); // (2 + 6) / 4: the F no longer counts
    assert.equal(res.body.courses.length, 3);
    console.log("PASS a planned retake replaces the previous failed grade");

    // 4. Unreachable good standing is reported, not faked.
    res = await me(hopeless.token, { hypotheticals: [{ courseId: String(c3._id), grade: "A+" }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.projected.academicStanding, "PROBATION");
    assert.equal(byCode(res.body, "CSEN 103").worstGradeToStayGood, null);
    assert.equal(res.body.escapePlan.reachable, false);
    assert.equal(res.body.escapePlan.uniformWorstGrade, null);
    assert.match(res.body.escapePlan.message, /cannot be reached/);
    console.log("PASS reports when good standing cannot be reached this term");

    // 5. A GPA of exactly 3.70 is probation; no current courses means nothing to plan.
    res = await me(boundary.token);
    assert.equal(res.status, 200);
    assert.equal(res.body.current.gpa, 3.7);
    assert.equal(res.body.current.academicStanding, "PROBATION");
    assert.equal(res.body.courses.length, 0);
    assert.equal(res.body.escapePlan.reachable, false);
    assert.match(res.body.escapePlan.message, /no current courses/);
    // Helper boundary: 3.70 is probation, 3.69 is good.
    assert.equal(worstGradeForGoodStanding(() => 3.7), null);
    assert.equal(worstGradeForGoodStanding(() => 3.69), "ANY");
    assert.equal(GRADES_WORST_FIRST[0], "F");
    assert(!GRADES_WORST_FIRST.includes("FA"));
    console.log("PASS 3.70 counts as probation and an empty term is explained");

    // 6. Normal students can simulate their own GPA from CURRENT records or their processed schedule.
    res = await me(normal.token, { hypotheticals: [{ courseId: String(c2._id), grade: "B+" }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.student.studentType, "NORMAL");
    assert.equal(res.body.current.source, "RECORDS");
    assert.equal(res.body.projected.gpa, 1.85); // (4 + 3.4) / 4

    // 6b. Normal student without CURRENT AcademicRecords falls back to processed active-term Schedule.
    res = await me(normalScheduleWithHistory.token, {
      hypotheticals: [
        { courseId: String(c2._id), grade: "B+" },
        { courseId: String(c3._id), grade: "A" },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.current.gpa, 2);
    assert.equal(res.body.current.source, "RECORDS");
    assert.equal(res.body.courses.length, 2);
    assert.equal(res.body.projected.gpa, 1.57); // (4 + 3.4 + 2) / 6
    assert.equal(byCode(res.body, "CSEN 102").worstGradeToStayGood, "ANY");

    // 6c. Normal student with NO AcademicRecords uses profile GPA + estimated prior curriculum hours (prior1 + prior2 = 4 hrs).
    res = await me(normalNoRecordsSem3.token, { hypotheticals: [] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.current.gpa, 3.8);
    assert.equal(res.body.current.academicStanding, "PROBATION");
    assert.equal(res.body.current.source, "PROFILE_ESTIMATED");
    assert.equal(res.body.current.priorCreditHours, 4);
    assert.equal(res.body.projected.gpa, 3.8);
    assert.equal(res.body.courses.length, 2);
    assert(res.body.courses.every((item) => item.worstGradeToStayGood === "PENDING"));

    res = await me(normalNoRecordsSem3.token, {
      hypotheticals: [
        { courseId: String(c2._id), grade: "D" },
        { courseId: String(c3._id), grade: "D" },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.projected.gpa, 3.9); // (3.8*4 + 4*2 + 4*2) / 8
    assert.equal(res.body.projected.academicStanding, "PROBATION");
    assert.equal(byCode(res.body, "CSEN 102").worstGradeToStayGood, "C"); // C=3.65, C-=3.73

    // 6d. Semester-1 normal student with NO AcademicRecords projects directly from current-term courses.
    res = await me(normalNoRecordsSem1.token, {
      hypotheticals: [
        { courseId: String(c2._id), grade: "A" },
        { courseId: String(c3._id), grade: "B" },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.current.source, "PROFILE");
    assert.equal(res.body.current.priorCreditHours, null);
    assert.equal(res.body.projected.gpa, 1.5); // (1*2 + 2*2) / 4

    // 6e. Unprocessed (DRAFT) normal-student schedules are not leaked into GPA simulation.
    res = await me(normalDraftSchedule.token, { hypotheticals: [] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.courses.length, 0);
    assert.match(res.body.escapePlan.message, /processed current-term schedule/i);
    console.log("PASS normal students can simulate their own GPA (with records, processed schedule, or profile baseline)");

    // 7. Staff access follows the academic-history rule.
    const id = probation.profile.studentId;
    res = await staff(advisorUser, id, { hypotheticals: [{ courseId: String(c3._id), grade: "A" }] });
    assert.equal(res.status, 200);
    assert.equal(res.body.projected.gpa, 3);
    assert.equal((await staff(coordinator, id)).status, 200);
    assert.equal((await staff(removedAdvisorUser, id)).status, 403);
    assert.equal((await staff(admin, id)).status, 403);
    assert.equal((await staff(probation.account, hopeless.profile.studentId)).status, 403);
    assert.equal((await staff(advisorUser, normal.profile.studentId)).status, 404);
    assert.equal((await staff(advisorUser, "61-99999")).status, 404);
    assert.equal((await me(tokenFor(advisorUser))).status, 403);
    assert.equal((await request(app).post(`${BASE}/me/gpa-what-if`).send({})).status, 401);
    console.log("PASS role, active-advisor and student-ownership checks are enforced");

    // 8. Joi rejects malformed input before any work is done.
    const bad = async (body, path = `${BASE}/me/gpa-what-if`) => {
      const response = await request(app).post(path).set("Authorization", `Bearer ${probation.token}`).send(body);
      assert.equal(response.status, 400, JSON.stringify(body));
      return response;
    };
    await bad({ hypotheticals: [{ courseId: String(c3._id), grade: "E" }] });
    await bad({ hypotheticals: [{ courseId: "not-an-id", grade: "A" }] });
    await bad({ hypotheticals: [{ courseId: String(c3._id) }] });
    await bad({ hypotheticals: [{}] });
    await bad({ hypotheticals: [null] });
    await bad({ hypotheticals: [{ courseId: String(c3._id), grade: "A" }, { courseId: String(c3._id), grade: "B" }] });
    await bad({ hypotheticals: [{ courseId: String(c3._id), grade: "A", extra: 1 }] });
    await bad({ hypotheticals: "A" });
    await bad({ studentId: hopeless.profile.studentId });
    await bad({ hypotheticals: Array.from({ length: 31 }, () => ({ courseId: String(new mongoose.Types.ObjectId()), grade: "A" })) });
    const badParam = await staff(advisorUser, "abc");
    assert.equal(badParam.status, 400);
    console.log("PASS Joi rejects bad grades, ids, duplicates, unknown fields and bad params");

    // 9. Business rule: planned courses must belong to the student's curriculum or record.
    let rejected = await me(probation.token, { hypotheticals: [{ courseId: String(dmetOnly._id), grade: "A" }] });
    assert.equal(rejected.status, 400);
    assert.match(rejected.body.message, /curriculum or academic record/);
    rejected = await me(probation.token, { hypotheticals: [{ courseId: String(new mongoose.Types.ObjectId()), grade: "A" }] });
    assert.equal(rejected.status, 400);
    res = await me(probation.token, { hypotheticals: [{ courseId: String(c5._id), grade: "B" }] });
    assert.equal(res.status, 200);
    assert.equal(byCode(res.body, "CSEN 105").source, "NEW");
    console.log("PASS off-curriculum and unknown courses are rejected; new curriculum courses are accepted");

    // 10. The simulator never writes.
    assert.equal(await AcademicRecord.countDocuments(), recordCount);
    assert.equal(JSON.stringify(await Student.find().sort({ _id: 1 }).lean()), studentSnapshot);
    console.log("PASS no academic records or student profiles were changed");

    console.log("\nAll GPA what-if checks passed.");
  } finally {
    await mongoose.disconnect();
    await db.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
