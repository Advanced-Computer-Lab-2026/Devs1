const assert = require("node:assert/strict");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const {
  getMyExtraHoursRequestsAwaitingChoice,
  chooseExtraHoursSettlementIntent,
} = require("../../src/services/extraHoursSettlementChoiceService");
const {
  validateExtraHoursSettlementChoiceParams,
  validateExtraHoursSettlementChoiceBody,
} = require("../../src/validators/advisingStudentValidator");

const ids = {
  user: "64a000000000000000000001",
  student: "64a000000000000000000002",
  request: "64a000000000000000000003",
};

const sampleRequest = (overrides = {}) => ({
  _id: ids.request,
  student: ids.student,
  requestStatus: "OPEN",
  decisionStatus: "APPROVED",
  settlementStatus: "AWAITING_PAYMENT_CHOICE",
  settlementIntent: null,
  academicTerm: { academicYear: "2026/2027", season: "FALL" },
  requestedItems: [{
    course: { _id: "64a000000000000000000004", code: "CSEN 101", name: "Intro to CS" },
    requestedHours: 2,
    pricePerHour: 800,
    subtotal: 1600,
  }],
  totalRequestedHours: 2,
  totalCost: 1600,
  decisionNote: "Approved.",
  decidedAt: new Date("2026-10-01T10:00:00Z"),
  ...overrides,
});

const validationResult = (middleware, source, value) => {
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

const withMocks = async ({ requests = [sampleRequest()], updateResult, ownedRequest = true } = {}, run) => {
  const originals = {
    userFindById: User.findById,
    studentFindOne: Student.findOne,
    requestFind: ExtraHoursRequest.find,
    requestFindOne: ExtraHoursRequest.findOne,
    requestFindOneAndUpdate: ExtraHoursRequest.findOneAndUpdate,
    requestExists: ExtraHoursRequest.exists,
  };
  const calls = { listFilter: null, updateFilter: null, update: null, options: null };
  try {
    User.findById = () => ({ select() { return this; }, async lean() {
      return { _id: ids.user, role: "STUDENT", accountStatus: "ACTIVE" };
    } });
    Student.findOne = () => ({ select() { return this; }, async lean() {
      return { _id: ids.student, studentType: "ADVISING" };
    } });
    ExtraHoursRequest.find = (filter) => {
      calls.listFilter = filter;
      return {
        populate() { return this; },
        sort() { return this; },
        async lean() { return requests; },
      };
    };
    ExtraHoursRequest.findOne = () => ({ select() { return this; }, async lean() { return sampleRequest(); } });
    ExtraHoursRequest.findOneAndUpdate = (filter, update, options) => {
      calls.updateFilter = filter;
      calls.update = update;
      calls.options = options;
      return {
        populate() { return this; },
        async lean() { return updateResult; },
      };
    };
    ExtraHoursRequest.exists = async () => ownedRequest ? { _id: ids.request } : null;
    await run(calls);
  } finally {
    User.findById = originals.userFindById;
    Student.findOne = originals.studentFindOne;
    ExtraHoursRequest.find = originals.requestFind;
    ExtraHoursRequest.findOne = originals.requestFindOne;
    ExtraHoursRequest.findOneAndUpdate = originals.requestFindOneAndUpdate;
    ExtraHoursRequest.exists = originals.requestExists;
  }
};

const testValidation = () => {
  assert.equal(validationResult(validateExtraHoursSettlementChoiceParams, "params", { requestId: ids.request }).nextCalled, true);
  assert.equal(validationResult(validateExtraHoursSettlementChoiceParams, "params", { requestId: "bad" }).statusCode, 400);
  for (const settlementIntent of ["PAY_NOW", "NEXT_INSTALLMENT"]) {
    assert.equal(validationResult(validateExtraHoursSettlementChoiceBody, "body", { settlementIntent }).nextCalled, true);
  }
  for (const body of [
    {},
    { settlementIntent: "WALLET" },
    { settlementIntent: "DEFERRED" },
    { settlementIntent: "PAY_NOW", unexpected: true },
  ]) {
    assert.equal(validationResult(validateExtraHoursSettlementChoiceBody, "body", body).statusCode, 400);
  }
  assert.deepEqual(ExtraHoursRequest.schema.path("settlementIntent").enumValues, ["PAY_NOW", "NEXT_INSTALLMENT"]);
};

const testOwnAwaitingRequests = async () => {
  await withMocks({}, async (calls) => {
    const rows = await getMyExtraHoursRequestsAwaitingChoice({ id: ids.user, role: "STUDENT" });
    assert.equal(rows.length, 1);
    assert.deepEqual(calls.listFilter, {
      student: ids.student,
      requestStatus: "OPEN",
      decisionStatus: "APPROVED",
      $or: [
        { settlementStatus: "AWAITING_PAYMENT_CHOICE" },
        { settlementStatus: { $in: ["FAILED", "CANCELLED"] }, settlementOption: "GATEWAY", settlementIntent: "PAY_NOW" },
      ],
    });
    assert.equal(rows[0].requestId, ids.request);
    assert.equal(rows[0].totalCost, 1600);
    assert.equal(rows[0].requestedItems[0].pricePerHour, 800);
  });
};

const testOnlyAwaitingOrRetryableGatewayRequestsAreListed = async () => {
  const paid = sampleRequest({
    _id: "64a000000000000000000005",
    settlementStatus: "PAID",
    settlementOption: "GATEWAY",
    settlementIntent: "PAY_NOW",
    paymentAttempts: [{ method: "GATEWAY", status: "SUCCESS" }],
  });
  const reversed = sampleRequest({
    _id: "64a000000000000000000006",
    settlementStatus: "CANCELLED",
    settlementOption: "GATEWAY",
    settlementIntent: "PAY_NOW",
    paymentAttempts: [{ method: "GATEWAY", status: "SUCCESS" }],
  });
  const retryable = sampleRequest({
    _id: "64a000000000000000000007",
    settlementStatus: "CANCELLED",
    settlementOption: "GATEWAY",
    settlementIntent: "PAY_NOW",
    paymentAttempts: [{ method: "GATEWAY", status: "CANCELLED" }],
  });
  const noPayNowIntent = sampleRequest({
    _id: "64a000000000000000000008",
    settlementStatus: "FAILED",
    settlementOption: "GATEWAY",
    paymentAttempts: [{ method: "GATEWAY", status: "FAILED" }],
  });
  const installmentIntent = sampleRequest({
    _id: "64a000000000000000000009",
    settlementStatus: "FAILED",
    settlementOption: "GATEWAY",
    settlementIntent: "NEXT_INSTALLMENT",
    paymentAttempts: [{ method: "GATEWAY", status: "FAILED" }],
  });

  await withMocks({ requests: [sampleRequest(), paid, reversed, retryable, noPayNowIntent, installmentIntent] }, async () => {
    const rows = await getMyExtraHoursRequestsAwaitingChoice({ id: ids.user, role: "STUDENT" });
    assert.deepEqual(rows.map((row) => row.requestId), [ids.request, retryable._id]);
  });
};

const testSaveChoiceWithoutSettlement = async () => {
  const updated = sampleRequest({ settlementIntent: "PAY_NOW" });
  await withMocks({ updateResult: updated }, async (calls) => {
    const result = await chooseExtraHoursSettlementIntent(
      { id: ids.user, role: "STUDENT" },
      ids.request,
      "PAY_NOW"
    );
    assert.equal(result.settlementIntent, "PAY_NOW");
    assert.equal(result.settlementStatus, "AWAITING_PAYMENT_CHOICE");
    assert.deepEqual(calls.updateFilter, {
      _id: ids.request,
      student: ids.student,
      requestStatus: "OPEN",
      decisionStatus: "APPROVED",
      settlementStatus: "AWAITING_PAYMENT_CHOICE",
    });
    assert.deepEqual(calls.update, { $set: { settlementIntent: "PAY_NOW" } });
    assert.equal(calls.options.runValidators, true);
  });
};

const testForbiddenAndStaleRequests = async () => {
  await assert.rejects(
    () => getMyExtraHoursRequestsAwaitingChoice({ id: ids.user, role: "ADVISOR" }),
    (error) => error.statusCode === 403
  );
  await withMocks({ updateResult: null }, async () => {
    await assert.rejects(
      () => chooseExtraHoursSettlementIntent({ id: ids.user, role: "STUDENT" }, ids.request, "NEXT_INSTALLMENT"),
      (error) => error.statusCode === 409
    );
  });
  await withMocks({ updateResult: null, ownedRequest: false }, async () => {
    await assert.rejects(
      () => chooseExtraHoursSettlementIntent({ id: ids.user, role: "STUDENT" }, ids.request, "NEXT_INSTALLMENT"),
      (error) => error.statusCode === 404
    );
  });
};

const run = async () => {
  testValidation();
  await testOwnAwaitingRequests();
  await testOnlyAwaitingOrRetryableGatewayRequestsAreListed();
  await testSaveChoiceWithoutSettlement();
  await testForbiddenAndStaleRequests();
  console.log("Requirement 90 checks passed.");
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
