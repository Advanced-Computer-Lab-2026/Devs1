const assert = require("node:assert/strict");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const GraduationPlan = require("../../src/models/GraduationPlan");
const { decideExtraHoursRequest } = require("../../src/services/coordinatorExtraHoursService");
const {
  validateExtraHoursDecisionBody,
  validateExtraHoursRequestParams,
} = require("../../src/validators/coordinatorValidator");
const { requireRole } = require("../../src/middleware/roleMiddleware");

const ids = {
  coordinator: "64a000000000000000000001",
  request: "64a000000000000000000002",
  student: "64a000000000000000000003",
  advisor: "64a000000000000000000004",
  term: "64a000000000000000000005",
  course: "64a000000000000000000006",
};

const makeRequest = (overrides = {}) => ({
  _id: ids.request,
  student: ids.student,
  requestingAdvisor: ids.advisor,
  academicTerm: ids.term,
  requestedItems: [{
    course: ids.course,
    requestedHours: 3,
    pricingCategory: "NEW_COURSE",
    pricePerHour: 800,
    subtotal: 2400,
  }],
  totalRequestedHours: 3,
  standardCreditHourAllowance: 30,
  totalAllowedCreditHours: 34,
  totalCost: 2400,
  eligibilitySnapshot: {
    probationStudent: false,
    graduatingWithinOneYear: true,
    currentCreditHours: 31,
    resultingCreditHours: 34,
    maximumCreditHours: 34,
    eligible: true,
  },
  requestStatus: "OPEN",
  decisionStatus: "PENDING",
  settlementStatus: "NONE",
  ...overrides,
});

const thenableQuery = (value) => ({
  session() { return this; },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const leanQuery = (value) => ({
  select() { return this; },
  session() { return this; },
  async lean() { return value; },
});

const withMocks = async ({ request = makeRequest(), student = { _id: ids.student, studentId: "70-71577", studentType: "ADVISING", academicStanding: "GOOD_ACADEMIC_STANDING" } } = {}, run) => {
  const originals = {
    userFindById: User.findById,
    studentFindById: Student.findById,
    advisorFindById: Advisor.findById,
    termFindById: AcademicTerm.findById,
    courseFind: Course.find,
    graduationPlanFind: GraduationPlan.find,
    requestStartSession: ExtraHoursRequest.startSession,
    requestFindById: ExtraHoursRequest.findById,
    requestFindOneAndUpdate: ExtraHoursRequest.findOneAndUpdate,
  };
  const calls = { updateFilter: null, update: null, options: null };
  const session = {
    async withTransaction(callback) { await callback(); },
    async endSession() {},
  };

  try {
    User.findById = () => leanQuery({ _id: ids.coordinator, role: "COORDINATOR", accountStatus: "ACTIVE" });
    Student.findById = () => leanQuery(student);
    Advisor.findById = () => leanQuery({ _id: ids.advisor });
    AcademicTerm.findById = () => leanQuery({ _id: ids.term });
    Course.find = () => ({
      select() { return this; },
      session() { return this; },
      async lean() { return [{ _id: ids.course }]; },
    });
    GraduationPlan.find = () => ({
      populate() { return this; }, session() { return this; },
      async lean() { return [{ terms: [{ academicTerm: { termEndDate: new Date(Date.now() + 180 * 86400000) } }] }]; },
    });
    ExtraHoursRequest.startSession = async () => session;
    ExtraHoursRequest.findById = () => thenableQuery(request);
    ExtraHoursRequest.findOneAndUpdate = async (filter, update, options) => {
      calls.updateFilter = filter;
      calls.update = update;
      calls.options = options;
      return { ...request, ...update.$set };
    };
    await run(calls);
  } finally {
    User.findById = originals.userFindById;
    Student.findById = originals.studentFindById;
    Advisor.findById = originals.advisorFindById;
    AcademicTerm.findById = originals.termFindById;
    Course.find = originals.courseFind;
    GraduationPlan.find = originals.graduationPlanFind;
    ExtraHoursRequest.startSession = originals.requestStartSession;
    ExtraHoursRequest.findById = originals.requestFindById;
    ExtraHoursRequest.findOneAndUpdate = originals.requestFindOneAndUpdate;
  }
};

const validate = (middleware, source, value) => {
  const req = { [source]: value };
  let statusCode = 200;
  let responseBody;
  let nextCalled = false;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { responseBody = body; return this; },
  };
  middleware(req, res, () => { nextCalled = true; });
  return { req, statusCode, responseBody, nextCalled };
};

const testValidatorsAndAuthorization = () => {
  const validParams = validate(validateExtraHoursRequestParams, "params", { requestId: ids.request });
  assert.equal(validParams.nextCalled, true);
  const invalidParams = validate(validateExtraHoursRequestParams, "params", { requestId: "bad" });
  assert.equal(invalidParams.statusCode, 400);

  const validBody = validate(validateExtraHoursDecisionBody, "body", { status: "APPROVED", responseNote: "  Verified  " });
  assert.equal(validBody.nextCalled, true);
  assert.equal(validBody.req.body.responseNote, "Verified");
  for (const body of [
    { status: "PENDING", responseNote: "note" },
    { status: "REJECTED", responseNote: "  " },
    { status: "APPROVED" },
    { status: "REJECTED", responseNote: "x".repeat(2001) },
  ]) {
    assert.equal(validate(validateExtraHoursDecisionBody, "body", body).statusCode, 400);
  }

  let denied = false;
  requireRole("COORDINATOR")(
    { user: { role: "ADVISOR" } },
    { status(code) { denied = code === 403; return this; }, json() {} },
    () => assert.fail("Non-Coordinators must not make decisions.")
  );
  assert.equal(denied, true);
};

const testApproval = async () => withMocks({}, async (calls) => {
  const result = await decideExtraHoursRequest(
    { id: ids.coordinator, role: "COORDINATOR" },
    ids.request,
    { status: "APPROVED", responseNote: "Eligibility and cost verified." }
  );
  assert.equal(result.status, "APPROVED");
  assert.equal(result.settlementStatus, "AWAITING_PAYMENT_CHOICE");
  assert.equal(calls.update.$set.settlementStatus, "AWAITING_PAYMENT_CHOICE");
  assert.equal(calls.update.$set.decidedBy, ids.coordinator);
  assert.equal(calls.update.$set.decisionNote, "Eligibility and cost verified.");
  assert.deepEqual(calls.updateFilter, {
    _id: ids.request,
    requestStatus: "OPEN",
    decisionStatus: "PENDING",
  });
  assert.equal(calls.options.runValidators, true);
});

const testRepeatedCourseApproval = async () => withMocks({
  request: makeRequest({
    requestedItems: [{
      course: ids.course,
      requestedHours: 3,
      pricingCategory: "REPEATED_COURSE",
      pricePerHour: 1000,
      subtotal: 3000,
    }],
    totalCost: 3000,
  }),
}, async () => {
  const result = await decideExtraHoursRequest(
    { id: ids.coordinator, role: "COORDINATOR" },
    ids.request,
    { status: "APPROVED", responseNote: "Repeated-course costs verified." }
  );
  assert.equal(result.status, "APPROVED");
});

const testRejectionDoesNotUnlockSettlement = async () => withMocks({}, async (calls) => {
  const result = await decideExtraHoursRequest(
    { id: ids.coordinator, role: "COORDINATOR" },
    ids.request,
    { status: "REJECTED", responseNote: "Eligibility could not be confirmed." }
  );
  assert.equal(result.status, "REJECTED");
  assert.equal(result.settlementStatus, "NONE");
  assert.equal(Object.hasOwn(calls.update.$set, "settlementStatus"), false);
});

const testInvalidApproval = async (request, student) => withMocks({ request, student }, async (calls) => {
  await assert.rejects(
    () => decideExtraHoursRequest(
      { id: ids.coordinator, role: "COORDINATOR" },
      ids.request,
      { status: "APPROVED", responseNote: "Verified." }
    ),
    (error) => error.statusCode === 409
  );
  assert.equal(calls.update, null);
});

const testPendingOnlyAndRoleChecks = async () => {
  await withMocks({ request: makeRequest({ decisionStatus: "APPROVED" }) }, async (calls) => {
    await assert.rejects(
      () => decideExtraHoursRequest(
        { id: ids.coordinator, role: "COORDINATOR" },
        ids.request,
        { status: "REJECTED", responseNote: "Second decision." }
      ),
      (error) => error.statusCode === 409
    );
    assert.equal(calls.update, null);
  });

  await assert.rejects(
    () => decideExtraHoursRequest({ id: "x", role: "ADVISOR" }, ids.request, { status: "REJECTED", responseNote: "Note." }),
    (error) => error.statusCode === 403
  );
};

const main = async () => {
  testValidatorsAndAuthorization();
  await testApproval();
  await testRepeatedCourseApproval();
  await testRejectionDoesNotUnlockSettlement();
  await testInvalidApproval(makeRequest({ totalCost: 2401 }));
  await testInvalidApproval(makeRequest({ eligibilitySnapshot: { ...makeRequest().eligibilitySnapshot, probationStudent: true } }));
  await testInvalidApproval(makeRequest(), { studentId: "70-71577", studentType: "ADVISING", academicStanding: "PROBATION" });
  await testPendingOnlyAndRoleChecks();
  console.log("Requirement 87 tests passed.");
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
