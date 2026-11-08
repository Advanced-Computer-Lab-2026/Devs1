const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Types } = require("mongoose");
const AcademicRecord = require("../../src/models/AcademicRecord");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const Course = require("../../src/models/Course");
const ExitExamRequest = require("../../src/models/ExitExamRequest");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const GraduationPlan = require("../../src/models/GraduationPlan");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const {
  decideCoordinatorGraduationPlan,
  getGraduationPlanBuilder,
  getMyAdvisorSubmittedPlan,
  requestGraduationExitExam,
  saveGraduationPlan,
} = require("../../src/services/graduationPlanService");

const query = (result) => ({
  select() { return this; },
  populate() { return this; },
  sort() { return this; },
  limit() { return this; },
  lean: async () => result,
  then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
});

const fixture = (t, mathThreeStatus, mathFourStatus) => {
  const id = () => new Types.ObjectId();
  const viewer = { id: String(id()), role: "ADVISOR" };
  const advisor = { _id: id() };
  const student = { _id: id(), studentId: "61-10003", studentType: "ADVISING", major: "CS", currentSemester: 7 };
  const mathThree = { _id: id(), code: "MATH 301", name: "Mathematics III", creditHours: 8 };
  const mathFour = { _id: id(), code: "MATH 401", name: "Mathematics IV", creditHours: 4, prerequisites: [mathThree] };
  const winter = { _id: id(), season: "WINTER", academicYear: "2026/2027" };
  const spring = { _id: id(), season: "SPRING", academicYear: "2026/2027" };
  const summer = { _id: id(), season: "SUMMER", academicYear: "2026/2027" };
  const record = (course, status) => ({
    _id: id(), course, status, academicTerm: winter, creditHours: course.creditHours, attemptType: "REGULAR",
    grade: { FAILED: "F", COMPLETED: "A" }[status],
  });
  const records = [record(mathThree, mathThreeStatus)];
  if (mathFourStatus) records.push(record(mathFour, mathFourStatus));
  const draft = new GraduationPlan({
    student: student._id,
    createdByAdvisor: advisor._id,
    terms: mathThreeStatus === "CURRENT" ? [{
      academicTerm: spring._id,
      totalCreditHours: mathThree.creditHours + mathFour.creditHours,
      courses: [mathThree, mathFour].map((course) => ({
        course: course._id, academicTerm: spring._id, creditHours: course.creditHours,
      })),
    }] : [],
  });
  t.mock.method(Advisor, "findOne", () => query(advisor));
  t.mock.method(Student, "findOne", () => query(student));
  t.mock.method(AdvisorAssignment, "findOne", () => query(null));
  t.mock.method(AcademicTerm, "find", () => query([spring, summer]));
  t.mock.method(Course, "find", ({ _id }) =>
    query(_id ? [mathThree, mathFour].filter((course) => _id.$in.includes(String(course._id))) : [mathThree, mathFour]));
  t.mock.method(AcademicRecord, "find", ({ status }) => query(status
    ? records.filter((entry) => entry.status === status).map((entry) => ({ course: entry.course._id }))
    : records));
  t.mock.method(ExtraHoursRequest, "find", () => query([]));
  t.mock.method(ExitExamRequest, "find", () => query([]));
  t.mock.method(GraduationPlan, "findOne", () => query(draft));
  const save = t.mock.method(draft, "save", async () => draft.validate());
  const term = (academicTerm, ...courses) => ({
    academicTerm: String(academicTerm._id),
    courses: courses.map((course) => ({ courseId: String(course._id) })),
  });
  return { viewer, student, mathThree, mathFour, spring, summer, draft, save, term };
};

test("Math IV can be submitted for next semester while Math III is in progress", async (t) => {
  const { viewer, student, mathFour, spring, save, term } = fixture(t, "CURRENT");
  const workspace = await getGraduationPlanBuilder(viewer, student.studentId);
  assert.deepEqual(workspace.remainingCourses.map((course) => course.code), [mathFour.code]);
  const [prerequisite] = workspace.remainingCourses[0].prerequisites;
  assert.equal(prerequisite.inProgress, true);
  assert.equal(prerequisite.completed, false);
  assert.deepEqual(workspace.plan.terms[0].courses.map((course) => course.courseId), [String(mathFour._id)]);

  const result = await saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring, mathFour)],
  });
  assert.equal(result.status, "SUBMITTED");
  assert.equal(save.mock.callCount(), 1);
});

test("a failed prerequisite still has to be scheduled in an earlier term", async (t) => {
  const { viewer, student, mathThree, mathFour, spring, summer, save, term } = fixture(t, "FAILED");
  await assert.rejects(saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring, mathThree, mathFour)],
  }), { statusCode: 409, message: "MATH 401 must be planned after prerequisite MATH 301." });
  assert.equal(save.mock.callCount(), 0);

  const result = await saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring, mathThree), term(summer, mathFour)],
  });
  assert.equal(result.status, "SUBMITTED");
});

test("a completed prerequisite still allows submission", async (t) => {
  const { viewer, student, mathFour, spring, term } = fixture(t, "COMPLETED");
  const result = await saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring, mathFour)],
  });
  assert.equal(result.status, "SUBMITTED");
});

test("an in-progress prerequisite can make a failed course repeatable instead of exit-exam eligible", async (t) => {
  const { viewer, student, mathFour, spring, term } = fixture(t, "CURRENT", "FAILED");
  await assert.rejects(requestGraduationExitExam(viewer, student.studentId, {
    courseId: String(mathFour._id), reason: "Test request", terms: [term(spring)],
  }), { statusCode: 409, message: "This course can still be repeated in a future term of the graduation plan." });
});

test("submission links the one unscheduled failed course to its pending exit exam", async (t) => {
  const { viewer, student, mathFour, spring, draft, term } = fixture(t, "COMPLETED", "FAILED");
  const requestId = new Types.ObjectId();
  t.mock.method(ExitExamRequest, "findOne", (filter) => {
    assert.equal(String(filter.student), String(student._id));
    assert.equal(filter.failedCourse, String(mathFour._id));
    assert.deepEqual(filter.status.$in, ["PENDING", "APPROVED"]);
    return query({ _id: requestId });
  });
  const result = await saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring)],
  });
  assert.equal(result.status, "SUBMITTED");
  const [exam] = draft.terms[0].courses;
  assert.equal(String(exam.course), String(mathFour._id));
  assert.equal(String(exam.exitExamRequest), String(requestId));
  assert.equal(exam.creditHours, 0);
  assert.equal(exam.viaExitExam, true);
});

test("an unscheduled failed course needs a matching active exit exam request", async (t) => {
  const { viewer, student, spring, save, term } = fixture(t, "COMPLETED", "FAILED");
  t.mock.method(ExitExamRequest, "findOne", () => query(null));
  await assert.rejects(saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring)],
  }), { statusCode: 409 });
  assert.equal(save.mock.callCount(), 0);
});

test("more than one unscheduled course still blocks submission", async (t) => {
  const { viewer, student, spring, save, term } = fixture(t, "FAILED", "FAILED");
  const findExam = t.mock.method(ExitExamRequest, "findOne", () => query({ _id: new Types.ObjectId() }));
  await assert.rejects(saveGraduationPlan(viewer, student.studentId, {
    action: "SUBMIT", terms: [term(spring)],
  }), { statusCode: 409 });
  assert.equal(findExam.mock.callCount(), 0);
  assert.equal(save.mock.callCount(), 0);
});

test("a coordinator cannot accept a submitted plan with a pending exit exam", async (t) => {
  const coordinator = { _id: new Types.ObjectId(), role: "COORDINATOR", accountStatus: "ACTIVE" };
  const viewer = { id: String(coordinator._id), role: coordinator.role };
  const planId = new Types.ObjectId();
  t.mock.method(User, "findById", () => query(coordinator));
  t.mock.method(GraduationPlan, "findOne", () => query({
    terms: [{ courses: [{ viaExitExam: true, exitExamRequest: { status: "PENDING" } }] }],
  }));
  await assert.rejects(decideCoordinatorGraduationPlan(viewer, String(planId), {
    status: "ACCEPTED", responseNote: "Reviewed",
  }), { statusCode: 409, message: "This plan can be accepted once its linked exit exam request is approved." });
});

test("the submitted plan shows the exit exam reason and catalog hours without changing planned hours", async (t) => {
  const { viewer, mathThree, mathFour, spring } = fixture(t, "COMPLETED", "FAILED");
  const planId = new Types.ObjectId();
  t.mock.method(GraduationPlan, "findOne", () => query({
    _id: planId,
    status: "SUBMITTED",
    terms: [{
      academicTerm: spring._id,
      totalCreditHours: 6,
      courses: [
        { course: mathThree._id, academicTerm: spring._id, creditHours: 6 },
        { course: mathFour._id, academicTerm: spring._id, creditHours: 0, viaExitExam: true,
          exitExamRequest: { status: "PENDING", reason: "The course is only offered after the graduation deadline." } },
      ],
    }],
  }));
  const plan = await getMyAdvisorSubmittedPlan(viewer, String(planId));
  assert.equal(plan.detailsAvailable, true);
  assert.equal(plan.totalCreditHours, 6);
  const [scheduled, exam] = plan.terms[0].courses;
  assert.equal(scheduled.creditHours, 6);
  assert.equal(exam.creditHours, 0);
  assert.equal(exam.catalogCreditHours, 4);
  assert.equal(exam.exitExamStatus, "PENDING");
  assert.equal(exam.exitExamReason, "The course is only offered after the graduation deadline.");
});
