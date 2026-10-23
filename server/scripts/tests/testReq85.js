const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const Student = require("../../src/models/Student");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const Advisor = require("../../src/models/Advisor");
const User = require("../../src/models/User");
const { getExtraHoursRequests } = require("../../src/services/coordinatorExtraHoursService");
const { validateExtraHoursRequestListQuery } = require("../../src/validators/coordinatorValidator");

const ids = { first: "64a000000000000000000001", second: "64a000000000000000000002", advisor: "64a000000000000000000003" };
const students = [
  { _id: ids.first, studentId: "01-00001", user: { fullName: "First Student" } },
  { _id: ids.second, studentId: "01-00002", user: { fullName: "Second Student" } },
  { _id: "64a000000000000000000004", studentId: "01-00003", user: { fullName: "Student Without Requests" } },
];
const rows = [
  { _id: "request1", student: ids.first, decisionStatus: "PENDING", settlementStatus: "NONE" },
  { _id: "request2", student: ids.first, decisionStatus: "APPROVED", settlementStatus: "PAID", settlementOption: "WALLET" },
  { _id: "request3", student: ids.second, decisionStatus: "PENDING", settlementStatus: "NONE" },
].map((row) => ({ ...row, requestingAdvisor: ids.advisor, requestedItems: [], totalCost: 0 }));
const queryResult = (value) => ({
  select() { return this; }, sort() { return this; }, populate() { return this; },
  lean: async () => value,
});
const validate = (query) => {
  const req = { query };
  let status = 200;
  let body;
  let next = false;
  validateExtraHoursRequestListQuery(req, {
    status(code) { status = code; return this; }, json(value) { body = value; },
  }, () => { next = true; });
  return { req, status, body, next };
};

const main = async () => {
  const originals = [];
  const stub = (model, method, value) => { originals.push([model, method, model[method]]); model[method] = value; };
  let studentQuery;
  let requestQuery;
  let requestReads = 0;
  let lookupFails = false;
  let server;
  let passed = 0;
  const oldSecret = process.env.JWT_SECRET;
  const test = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
  try {
    stub(Student, "findOne", (query) => {
      studentQuery = query;
      if (lookupFails) throw new Error("Private database failure");
      return queryResult(students.find((student) => student.studentId === query.studentId) || null);
    });
    stub(User, "find", () => queryResult([{ _id: "advisor-user" }]));
    stub(Advisor, "find", () => ({ distinct: async () => [ids.advisor] }));
    stub(ExtraHoursRequest, "find", (query) => {
      requestReads++;
      requestQuery = query;
      const matches = rows.filter((row) => (!query.student || row.student === query.student) &&
        (!query.decisionStatus || row.decisionStatus === query.decisionStatus) &&
        (!query.settlementStatus || row.settlementStatus === query.settlementStatus) &&
        (!query.settlementOption || row.settlementOption === query.settlementOption) &&
        (!query.$or || !row.settlementOption) &&
        (!query.requestingAdvisor || query.requestingAdvisor.$in.includes(row.requestingAdvisor)));
      return queryResult(matches.map((row) => ({ ...row,
        student: students.find((student) => student._id === row.student), requestingAdvisor: null,
      })));
    });

    await test("Joi accepts full ID, preserves leading zeros and trims whitespace", () => {
      const result = validate({ studentId: " 01-00001 " });
      assert.equal(result.next, true); assert.equal(result.req.validated.query.studentId, "01-00001");
    });
    await test("Joi accepts omitted, empty and whitespace-only search", () => {
      for (const query of [{}, { studentId: "" }, { studentId: "   " }]) assert.equal(validate(query).next, true);
    });
    await test("Joi rejects malformed IDs, partial IDs, regex, arrays, objects, null and numbers", () => {
      for (const studentId of ["1-00001", "01-0000", "01-000001", "01-0000a", ".*", "01", 100001, null, ["01-00001"], { $ne: null }]) {
        const result = validate({ studentId });
        assert.equal(result.status, 400); assert.equal(result.next, false);
        assert.equal(result.body.errors[0].field, "studentId");
      }
      assert.equal(validate({ studentId: "01-00001", injectedField: "bad" }).status, 400);
    });
    await test("exact student lookup returns all that student's requests and excludes other students", async () => {
      const result = await getExtraHoursRequests({ studentId: "01-00001" });
      assert.deepEqual(studentQuery, { studentId: "01-00001" });
      assert.deepEqual(requestQuery, { student: ids.first });
      assert.deepEqual(result.map((row) => row.id), ["request1", "request2"]);
      assert.ok(result.every((row) => row.student.studentId === "01-00001"));
    });
    await test("a different student returns only their requests", async () => {
      assert.deepEqual((await getExtraHoursRequests({ studentId: "01-00002" })).map((row) => row.id), ["request3"]);
    });
    await test("nonexistent student returns empty without an unscoped request query", async () => {
      const before = requestReads;
      assert.deepEqual(await getExtraHoursRequests({ studentId: "99-99999" }), []);
      assert.equal(requestReads, before);
    });
    await test("an existing student with no extra-hours requests returns empty", async () => {
      assert.deepEqual(await getExtraHoursRequests({ studentId: "01-00003" }), []);
      assert.equal(requestQuery.student, "64a000000000000000000004");
    });
    await test("student search intersects all existing filters including not-selected settlement", async () => {
      const result = await getExtraHoursRequests({ studentId: "01-00001", requestingAdvisor: "Advisor",
        decisionStatus: "PENDING", settlementStatus: "NONE", settlementOption: "NOT_SELECTED" });
      assert.deepEqual(result.map((row) => row.id), ["request1"]);
      assert.equal(requestQuery.student, ids.first);
      assert.deepEqual(requestQuery.requestingAdvisor, { $in: [ids.advisor] });
      assert.deepEqual(requestQuery.$or, [{ settlementOption: { $exists: false } }, { settlementOption: null }]);
    });
    await test("conflicting filters yield an empty result, never another student's request", async () => {
      assert.deepEqual(await getExtraHoursRequests({ studentId: "01-00002", decisionStatus: "APPROVED" }), []);
    });
    await test("clearing search retains the existing unfiltered behavior", async () => {
      assert.equal((await getExtraHoursRequests({ studentId: "" })).length, 3);
      assert.deepEqual(requestQuery, {});
    });

    process.env.JWT_SECRET = "req85-isolated-test-secret";
    const app = express();
    app.use("/api/coordinator", require("../../src/routes/coordinatorRoutes"));
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/coordinator/extra-hours-requests`;
    const get = (query, role = "COORDINATOR") => fetch(`${baseUrl}?${query}`, {
      headers: role ? { Authorization: `Bearer ${jwt.sign({ id: "coordinator-user", role }, process.env.JWT_SECRET)}` } : {},
    });
    await test("HTTP authentication and role guard reject anonymous and non-coordinator users", async () => {
      assert.equal((await get("studentId=01-00001", null)).status, 401);
      for (const role of ["STUDENT", "ADVISOR", "ADMINISTRATOR"]) assert.equal((await get("studentId=01-00001", role)).status, 403);
    });
    await test("HTTP Joi validation runs before model reads", async () => {
      const before = requestReads;
      for (const query of ["studentId=bad", "studentId=01-00001&studentId=01-00002", "studentId%5B%24ne%5D=x"]) {
        const response = await get(query); assert.equal(response.status, 400);
        assert.ok((await response.json()).errors.length);
      }
      assert.equal(requestReads, before);
    });
    await test("real HTTP chain uses normalized ID and combines normalized existing filters", async () => {
      const response = await get(new URLSearchParams({ studentId: " 01-00001 ", decisionStatus: "pending", settlementStatus: "none", settlementOption: "not_selected", requestingAdvisor: " Advisor " }));
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).requests.map((row) => row.id), ["request1"]);
      assert.equal(studentQuery.studentId, "01-00001");
      assert.equal(requestQuery.decisionStatus, "PENDING");
    });
    await test("HTTP no match and clearing search return the established response contract", async () => {
      assert.deepEqual(await (await get("studentId=99-99999")).json(), { requests: [] });
      assert.equal((await (await get("studentId=")).json()).requests.length, 3);
    });
    await test("HTTP database failure returns generic error without private details", async () => {
      const originalError = console.error;
      lookupFails = true;
      try {
        console.error = () => {};
        const response = await get("studentId=01-00001");
        assert.equal(response.status, 500);
        assert.deepEqual(await response.json(), { message: "Unable to load extra-hours requests." });
      } finally { console.error = originalError; lookupFails = false; }
    });
    console.log(`Requirement 85: ${passed} checks passed; isolated fixtures, no database connection.`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const [model, method, original] of originals) model[method] = original;
    if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  }
};
main().catch((error) => { console.error(error); process.exitCode = 1; });
