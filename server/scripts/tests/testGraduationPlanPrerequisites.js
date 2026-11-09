const assert = require("node:assert/strict");
const { test } = require("node:test");
const { connection, Types } = require("mongoose");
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
const { validateCoordinatorExitExamDecisionBody } = require("../../src/validators/graduationPlanValidator");
const {
  decideCoordinatorGraduationExitExam,
  decideCoordinatorGraduationPlan,
  getCoordinatorGraduationPlan,
  getGraduationPlanBuilder,
  getMyAdvisorGraduationPlans,
  getMyAdvisorSubmittedPlan,
  requestGraduationExitExam,
  saveGraduationPlan,
} = require("../../src/services/graduationPlanService");

const query = (result) => ({
  select() { return this; },
  populate() { return this; },
  session() { return this; },
  sort() { return this; },
  limit() { return this; },
  lean: async () => result,
  then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
});

test("the advisor's unsubmitted table starts at semester 8 and submitted plans remain visible", async (t) => {
  const advisor = { _id: new Types.ObjectId() };
  const viewer = { id: String(new Types.ObjectId()), role: "ADVISOR" };
  const students = [7, 8, 9, 7, 8].map((currentSemester, index) => ({
    _id: new Types.ObjectId(), studentId: `61-1000${index}`, currentSemester, major: "CS",
  }));
  const [earlyDraft, eligibleDraft, eligibleWithoutDraft, earlySubmitted, eligibleSubmitted] = students;
  const studentIds = students.map((student) => student._id);
  const drafts = [earlyDraft, eligibleDraft].map((student) => ({ _id: new Types.ObjectId(), student: student._id }));
  const submitted = [earlySubmitted, eligibleSubmitted].map((student) => ({
    _id: new Types.ObjectId(), student, status: "SUBMITTED", terms: [],
  }));
  t.mock.method(Advisor, "findOne", () => query(advisor));
  t.mock.method(AdvisorAssignment, "find", () => query(studentIds.map((student) => ({ student }))));
  t.mock.method(Student, "find", (filter) => {
    assert.deepEqual(filter, { _id: { $in: studentIds }, studentType: "ADVISING", currentSemester: { $gte: 8 } });
    return query(students.filter((student) => student.currentSemester >= filter.currentSemester.$gte));
  });
  t.mock.method(GraduationPlan, "find", (filter) => {
    assert.deepEqual(filter.student, { $in: studentIds });
    return query(filter.status === "DRAFT" ? drafts : submitted);
  });

  const result = await getMyAdvisorGraduationPlans(viewer);
  assert.deepEqual(result.students.map((student) => student.studentId), [eligibleDraft.studentId, eligibleWithoutDraft.studentId]);
  assert.equal(result.students[0].draft.id, String(drafts[1]._id));
  assert.equal(result.students[1].draft, null);
  assert.deepEqual(result.submitted.map((plan) => plan.studentId), [earlySubmitted.studentId, eligibleSubmitted.studentId]);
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

test("advisor and coordinator details show the exam notes and catalog hours separately from planned hours", async (t) => {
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
          exitExamRequest: { status: "APPROVED", reason: "The course is only offered after the graduation deadline.", responseNote: "Approved for an exit exam." } },
      ],
    }],
  }));
  const details = await Promise.all([
    getMyAdvisorSubmittedPlan(viewer, String(planId)),
    getCoordinatorGraduationPlan(String(planId)),
  ]);
  for (const plan of details) {
    assert.equal(plan.detailsAvailable, true);
    assert.equal(plan.totalCreditHours, 6);
    const [scheduled, exam] = plan.terms[0].courses;
    assert.equal(scheduled.creditHours, 6);
    assert.equal(exam.creditHours, 0);
    assert.equal(exam.catalogCreditHours, 4);
    assert.equal(exam.exitExamStatus, "APPROVED");
    assert.equal(exam.exitExamReason, "The course is only offered after the graduation deadline.");
    assert.equal(exam.exitExamResponseNote, "Approved for an exit exam.");
  }
});

const coordinatorDecisionFixture = (t) => {
  const id = () => new Types.ObjectId();
  const coordinator = { _id: id(), role: "COORDINATOR", accountStatus: "ACTIVE" };
  const viewer = { id: String(coordinator._id), role: coordinator.role };
  const session = {};
  const request = { _id: id(), student: id(), failedCourse: id(), status: "PENDING" };
  const academicTerms = [{ _id: id(), academicYear: "2026/2027", season: "SPRING" }];
  const plan = {
    _id: id(), student: request.student, status: "SUBMITTED", submittedAt: new Date("2026-11-01"), rejectionCount: 0,
    terms: [{ academicTerm: academicTerms[0]._id, courses: [{ course: request.failedCourse, exitExamRequest: request._id, viaExitExam: true }] }],
  };
  const planId = String(plan._id);
  let pendingPlan;
  let pendingRequest;
  t.mock.method(User, "findById", () => query(coordinator));
  t.mock.method(connection, "transaction", async (work) => {
    pendingPlan = { ...plan };
    pendingRequest = { ...request };
    await work(session);
    Object.assign(plan, pendingPlan);
    Object.assign(request, pendingRequest);
  });
  t.mock.method(GraduationPlan, "findById", () => query(plan));
  t.mock.method(GraduationPlan, "updateOne", async (filter, update, options) => {
    assert.deepEqual(filter, { _id: planId, status: "SUBMITTED" });
    assert.deepEqual(options, { session, runValidators: true });
    Object.assign(pendingPlan, update.$set);
    pendingPlan.rejectionCount += update.$inc?.rejectionCount || 0;
    return { matchedCount: 1 };
  });
  t.mock.method(ExitExamRequest, "updateOne", async (filter, update, options) => {
    assert.deepEqual(filter, { _id: request._id, student: request.student, failedCourse: request.failedCourse, status: "PENDING" });
    assert.deepEqual(options, { session, runValidators: true });
    if (pendingRequest.status !== "PENDING") return { matchedCount: 0 };
    Object.assign(pendingRequest, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(GraduationPlan, "findOne", () => query({
    ...plan,
    terms: plan.terms.map((term) => ({
      ...term,
      courses: term.courses.map((course) => course.viaExitExam ? { ...course, exitExamRequest: request } : course),
    })),
  }));
  t.mock.method(AcademicTerm, "find", ({ _id }) =>
    query(academicTerms.filter((term) => _id.$in.includes(String(term._id)))));
  t.mock.method(GraduationPlan, "findOneAndUpdate", (filter, update) => {
    assert.deepEqual(filter, { _id: planId, status: "SUBMITTED", submittedAt: plan.submittedAt });
    Object.assign(plan, update.$set);
    return query(plan);
  });
  return { viewer, planId, plan, request, academicTerms };
};

test("accepting the exit exam leaves the plan submitted until it is separately accepted", async (t) => {
  const { viewer, planId, plan, request } = coordinatorDecisionFixture(t);
  const result = await decideCoordinatorGraduationExitExam(viewer, planId, {
    status: "ACCEPTED", responseNote: "  Approved for an exit exam.  ",
  });
  assert.equal(result.status, "SUBMITTED");
  assert.equal(result.exitExamStatus, "APPROVED");
  assert.equal(plan.status, "SUBMITTED");
  assert.equal(plan.responseNote, undefined);
  assert.equal(request.responseNote, "Approved for an exit exam.");

  const accepted = await decideCoordinatorGraduationPlan(viewer, planId, {
    status: "ACCEPTED", responseNote: "Plan reviewed.",
  });
  assert.equal(accepted.status, "ACCEPTED");
  assert.equal(plan.status, "ACCEPTED");
  assert.equal(plan.responseNote, "Plan reviewed.");
  assert.equal(request.responseNote, "Approved for an exit exam.");
});

test("a combined review accepts the exit exam and plan in one transaction with distinct notes", async (t) => {
  const { viewer, planId, plan, request } = coordinatorDecisionFixture(t);
  const result = await decideCoordinatorGraduationExitExam(viewer, planId, {
    status: "ACCEPTED", responseNote: "Exam approved.", planStatus: "ACCEPTED", planResponseNote: "Plan approved.",
  });
  assert.equal(result.status, "ACCEPTED");
  assert.equal(plan.status, "ACCEPTED");
  assert.equal(plan.responseNote, "Plan approved.");
  assert.equal(request.status, "APPROVED");
  assert.equal(request.responseNote, "Exam approved.");
});

test("three consecutive seasons across academic years allow acceptance even with a later empty term", async (t) => {
  const { viewer, planId, plan, request, academicTerms } = coordinatorDecisionFixture(t);
  request.status = "APPROVED";
  const summer = { _id: new Types.ObjectId(), academicYear: "2026/2027", season: "SUMMER" };
  const winter = { _id: new Types.ObjectId(), academicYear: "2027/2028", season: "WINTER" };
  const later = { _id: new Types.ObjectId(), academicYear: "2027/2028", season: "SPRING" };
  academicTerms.push(summer, winter, later);
  plan.terms.push(
    { academicTerm: winter._id, courses: [{ course: new Types.ObjectId() }] },
    { academicTerm: summer._id, courses: [{ course: new Types.ObjectId() }] },
    { academicTerm: later._id, courses: [] },
  );
  t.mock.method(Course, "find", () => query([]));

  assert.equal((await getCoordinatorGraduationPlan(planId)).completionWithinOneYear, true);
  const result = await decideCoordinatorGraduationPlan(viewer, planId, { status: "ACCEPTED", responseNote: "Plan approved." });
  assert.equal(result.status, "ACCEPTED");
});

test("a combined acceptance spanning four seasons leaves both decisions unchanged even if the middle seasons are empty", async (t) => {
  const { viewer, planId, plan, request, academicTerms } = coordinatorDecisionFixture(t);
  const later = { _id: new Types.ObjectId(), academicYear: "2027/2028", season: "SPRING" };
  academicTerms.push(later);
  plan.terms.push({ academicTerm: later._id, courses: [{ course: new Types.ObjectId() }] });
  t.mock.method(Course, "find", () => query([]));

  assert.equal((await getCoordinatorGraduationPlan(planId)).completionWithinOneYear, false);
  await assert.rejects(decideCoordinatorGraduationExitExam(viewer, planId, {
    status: "ACCEPTED", responseNote: "Exam approved.", planStatus: "ACCEPTED", planResponseNote: "Plan approved.",
  }), { statusCode: 409 });
  assert.equal(plan.status, "SUBMITTED");
  assert.equal(request.status, "PENDING");
});

test("a missing academic term for a planned course blocks acceptance", async (t) => {
  const { viewer, planId, plan, request } = coordinatorDecisionFixture(t);
  request.status = "APPROVED";
  plan.terms.push({ academicTerm: new Types.ObjectId(), courses: [{ course: new Types.ObjectId() }] });

  await assert.rejects(decideCoordinatorGraduationPlan(viewer, planId, {
    status: "ACCEPTED", responseNote: "Plan reviewed.",
  }), { statusCode: 409 });
  assert.equal(plan.status, "SUBMITTED");
});

test("rejecting a pending exit exam returns the plan to draft and saves the two notes separately", async (t) => {
  const { viewer, planId, plan, request } = coordinatorDecisionFixture(t);
  const result = await decideCoordinatorGraduationExitExam(viewer, planId, {
    status: "REJECTED", responseNote: "Exit exam does not meet the requirements.", planStatus: "REJECTED", planResponseNote: "  Revise the plan.  ",
  });
  assert.equal(result.status, "DRAFT");
  assert.equal(plan.status, "DRAFT");
  assert.equal(plan.rejectionCount, 1);
  assert.equal(request.status, "REJECTED");
  assert.equal(request.responseNote, "Exit exam does not meet the requirements.");
  assert.equal(plan.responseNote, "Revise the plan.");
});

test("a repeated exit exam decision cannot reject the plan after the exam has been approved", async (t) => {
  const { viewer, planId, plan, request } = coordinatorDecisionFixture(t);
  request.status = "APPROVED";
  await assert.rejects(decideCoordinatorGraduationExitExam(viewer, planId, {
    status: "REJECTED", responseNote: "Stale decision.", planResponseNote: "Revise the plan.",
  }), { statusCode: 409 });
  assert.equal(plan.status, "SUBMITTED");
  assert.equal(plan.rejectionCount, 0);
  assert.equal(plan.responseNote, undefined);
  assert.equal(request.status, "APPROVED");
});

test("an exam rejection requires both notes and an approval only accepts the exam note", () => {
  const validate = (body) => {
    const req = { body };
    let result;
    const res = { status: () => res, json: ({ errors }) => { result = errors; } };
    validateCoordinatorExitExamDecisionBody(req, res, () => { result = req.validated.body; });
    return result;
  };
  assert.deepEqual(validate({ status: "REJECTED", responseNote: "Exam rejected." }).map((error) => error.field), ["planResponseNote"]);
  assert.deepEqual(validate({ status: "REJECTED", planResponseNote: "Plan rejected." }).map((error) => error.field), ["responseNote"]);
  assert.deepEqual(validate({ status: "ACCEPTED", responseNote: " Approved. " }), { status: "ACCEPTED", responseNote: "Approved." });
  assert.deepEqual(validate({ status: "ACCEPTED", responseNote: "Approved.", planResponseNote: "Plan note." }).map((error) => error.field), ["planResponseNote"]);
  const combined = { status: "ACCEPTED", responseNote: "Approved.", planStatus: "ACCEPTED", planResponseNote: "Plan note." };
  assert.deepEqual(validate(combined), combined);
  assert.deepEqual(validate({ ...combined, status: "REJECTED" }).map((error) => error.field), ["planStatus"]);
});

test("advisors cannot decide an exit exam", async () => {
  const id = String(new Types.ObjectId());
  await assert.rejects(decideCoordinatorGraduationExitExam({ id, role: "ADVISOR" }, id, {
    status: "ACCEPTED", responseNote: "Unauthorized.",
  }), { statusCode: 403 });
});
