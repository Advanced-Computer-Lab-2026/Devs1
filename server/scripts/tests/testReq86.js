const assert = require("node:assert/strict");
const Advisor = require("../../src/models/Advisor");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const User = require("../../src/models/User");
const { getExtraHoursRequests } = require("../../src/services/coordinatorExtraHoursService");
const { validateExtraHoursRequestListQuery } = require("../../src/validators/coordinatorValidator");
const { requireRole } = require("../../src/middleware/roleMiddleware");

const validateQuery = (query) => {
  const req = { query };
  let statusCode = 200;
  let responseBody;
  let nextCalled = false;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { responseBody = body; return this; },
  };
  validateExtraHoursRequestListQuery(req, res, () => { nextCalled = true; });
  return { req, statusCode, responseBody, nextCalled };
};

const testValidation = () => {
  const valid = validateQuery({
    requestingAdvisor: "  Omar Samir  ",
    decisionStatus: "pending",
    settlementOption: "not_selected",
    settlementStatus: "none",
  });
  assert.equal(valid.nextCalled, true);
  assert.deepEqual(valid.req.query, {
    requestingAdvisor: "Omar Samir",
    decisionStatus: "PENDING",
    settlementOption: "NOT_SELECTED",
    settlementStatus: "NONE",
  });

  const invalid = validateQuery({ decisionStatus: "WAITING" });
  assert.equal(invalid.nextCalled, false);
  assert.equal(invalid.statusCode, 400);
};

const testCoordinatorAuthorization = () => {
  const authorize = requireRole("COORDINATOR");
  let forbiddenStatus;
  let coordinatorNextCalled = false;
  authorize(
    { user: { role: "ADVISOR" } },
    { status(code) { forbiddenStatus = code; return this; }, json() {} },
    () => assert.fail("An Advisor must not reach the Coordinator request list.")
  );
  assert.equal(forbiddenStatus, 403);
  authorize(
    { user: { role: "COORDINATOR" } },
    {},
    () => { coordinatorNextCalled = true; }
  );
  assert.equal(coordinatorNextCalled, true);
};

const testFilteringAndFormatting = async () => {
  const originals = {
    userFind: User.find,
    advisorFind: Advisor.find,
    requestFind: ExtraHoursRequest.find,
  };
  const advisorUserId = "user-id";
  const advisorId = "advisor-id";
  const requestId = "request-id";
  let userQuery;
  let advisorQuery;
  let requestQuery;
  try {
    User.find = (query) => {
      userQuery = query;
      return {
        select() { return this; },
        async lean() { return [{ _id: advisorUserId }]; },
      };
    };
    Advisor.find = (query) => {
      advisorQuery = query;
      return { async distinct(path) { assert.equal(path, "_id"); return [advisorId]; } };
    };
    ExtraHoursRequest.find = (query) => {
      if (query.requestStatus?.$in) return { select() { return this; }, async lean() { return []; } };
      requestQuery = query;
      return {
        select() { return this; },
        sort() { return this; },
        populate() { return this; },
        async lean() {
          return [{
            _id: requestId,
            student: { studentId: "70-71577", user: { fullName: "Student Name", email: "student@student.guc.edu.eg" } },
            requestingAdvisor: { user: { fullName: "Omar Samir", email: "omar@guc.edu.eg" } },
            academicTerm: { academicYear: "2026/2027", season: "WINTER" },
            requestedItems: [{ course: { code: "CSEN 601", name: "Course", creditHours: 3 }, requestedHours: 3, subtotal: 2400 }],
            totalRequestedHours: 3,
            totalCost: 2400,
            eligibilitySnapshot: { eligible: true, probationStudent: false, graduatingWithinOneYear: true, currentCreditHours: 31, resultingCreditHours: 34, maximumCreditHours: 34 },
            decisionStatus: "PENDING",
            settlementStatus: "NONE",
            submittedAt: new Date("2026-09-27T06:59:26.000Z"),
          }];
        },
      };
    };

    const requests = await getExtraHoursRequests({
      requestingAdvisor: "Omar.*",
      decisionStatus: "PENDING",
      settlementOption: "NOT_SELECTED",
      settlementStatus: "NONE",
    });

    assert.equal(userQuery.role, "ADVISOR");
    assert.equal(userQuery.$or[0].fullName.source, "Omar\\.\\*");
    assert.equal(userQuery.$or[1].email.source, "Omar\\.\\*");
    assert.deepEqual(advisorQuery, { user: { $in: [advisorUserId] } });
    assert.deepEqual(requestQuery, {
      requestingAdvisor: { $in: [advisorId] },
      decisionStatus: "PENDING",
      $or: [{ settlementOption: { $exists: false } }, { settlementOption: null }],
      settlementStatus: "NONE",
    });
    assert.equal(requests[0].id, requestId);
    assert.equal(requests[0].student.fullName, "Student Name");
    assert.equal(requests[0].requestedItems[0].courseCode, "CSEN 601");
    assert.equal(requests[0].eligibility.maximumCreditHours, 34);
  } finally {
    User.find = originals.userFind;
    Advisor.find = originals.advisorFind;
    ExtraHoursRequest.find = originals.requestFind;
  }
};

const main = async () => {
  testValidation();
  testCoordinatorAuthorization();
  await testFilteringAndFormatting();
  console.log("Requirement 86 tests passed.");
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
