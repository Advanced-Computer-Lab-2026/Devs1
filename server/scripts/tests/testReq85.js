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
  let duplicateRows = [];
  let server;
  let passed = 0;
  const oldSecret = process.env.JWT_SECRET;
  const test = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
  try {
    stub(Student, "find", (query) => {
      studentQuery = query;
      if (lookupFails) throw new Error("Private database failure");
      return queryResult(students.filter((student) => query.studentId.test(student.studentId)));
    });
    stub(User, "find", () => queryResult([{ _id: "advisor-user" }]));
    stub(Advisor, "find", () => ({ distinct: async () => [ids.advisor] }));
    stub(ExtraHoursRequest, "find", (query) => {
      if (query.requestStatus?.$in) return queryResult(duplicateRows);
      requestReads++;
      requestQuery = query;
      const matches = [...rows, ...duplicateRows].filter((row) => (!query.student || query.student.$in.includes(row.student)) &&
        (!query._id?.$nin || !query._id.$nin.includes(row._id)) &&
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
    await test("Joi accepts trimmed prefixes, middle fragments and suffixes", () => {
      for (const studentId of ["01-", "1-000", "00002", "01", " 01- "]) {
        const result = validate({ studentId });
        assert.equal(result.next, true);
        assert.equal(result.req.validated.query.studentId, studentId.trim());
      }
    });
    await test("Joi rejects oversized input, letters, regex, arrays, objects, null and numbers", () => {
      for (const studentId of ["01-000001", "01-0000a", ".*", "01 00", 100001, null, ["01-00001"], { $ne: null }]) {
        const result = validate({ studentId });
        assert.equal(result.status, 400); assert.equal(result.next, false);
        assert.equal(result.body.errors[0].field, "studentId");
      }
      assert.equal(validate({ studentId: "01-00001", injectedField: "bad" }).status, 400);
    });
    await test("full student ID returns all that student's requests and excludes other students", async () => {
      const result = await getExtraHoursRequests({ studentId: "01-00001" });
      assert.deepEqual(studentQuery, { studentId: /01-00001/ });
      assert.deepEqual(requestQuery, { student: { $in: [ids.first] } });
      assert.deepEqual(result.map((row) => row.id), ["request1", "request2"]);
      assert.ok(result.every((row) => row.student.studentId === "01-00001"));
    });
    await test("a different student returns only their requests", async () => {
      assert.deepEqual((await getExtraHoursRequests({ studentId: "01-00002" })).map((row) => row.id), ["request3"]);
    });
    await test("partial ID returns requests for every matching student", async () => {
      assert.deepEqual((await getExtraHoursRequests({ studentId: "01-" })).map((row) => row.id), ["request1", "request2", "request3"]);
      assert.deepEqual(requestQuery.student, { $in: students.map((student) => student._id) });
      assert.equal(studentQuery.studentId.source, "01-");
    });
    await test("middle and suffix fragments match anywhere in the ID", async () => {
      assert.equal((await getExtraHoursRequests({ studentId: "1-000" })).length, 3);
      assert.deepEqual((await getExtraHoursRequests({ studentId: "00002" })).map((row) => row.id), ["request3"]);
    });
    await test("nonexistent student returns empty without an unscoped request query", async () => {
      const before = requestReads;
      assert.deepEqual(await getExtraHoursRequests({ studentId: "99-99999" }), []);
      assert.equal(requestReads, before);
    });
    await test("an existing student with no extra-hours requests returns empty", async () => {
      assert.deepEqual(await getExtraHoursRequests({ studentId: "01-00003" }), []);
      assert.deepEqual(requestQuery.student, { $in: ["64a000000000000000000004"] });
    });
    await test("student search intersects all existing filters including not-selected settlement", async () => {
      const result = await getExtraHoursRequests({ studentId: "01-00001", requestingAdvisor: "Advisor",
        decisionStatus: "PENDING", settlementStatus: "NONE", settlementOption: "NOT_SELECTED" });
      assert.deepEqual(result.map((row) => row.id), ["request1"]);
      assert.deepEqual(requestQuery.student, { $in: [ids.first] });
      assert.deepEqual(requestQuery.requestingAdvisor, { $in: [ids.advisor] });
      assert.deepEqual(requestQuery.$or, [{ settlementOption: { $exists: false } }, { settlementOption: null }]);
    });
    await test("conflicting filters yield an empty result, never another student's request", async () => {
      assert.deepEqual(await getExtraHoursRequests({ studentId: "01-00002", decisionStatus: "APPROVED" }), []);
    });
    await test("partial ID intersects decision and settlement filters across matching students", async () => {
      assert.deepEqual((await getExtraHoursRequests({ studentId: "01-", decisionStatus: "PENDING", settlementStatus: "NONE" })).map((row) => row.id), ["request1", "request3"]);
      assert.deepEqual((await getExtraHoursRequests({ studentId: "01-", settlementOption: "WALLET" })).map((row) => row.id), ["request2"]);
    });
    await test("clearing search retains the existing unfiltered behavior", async () => {
      assert.equal((await getExtraHoursRequests({ studentId: "" })).length, 3);
      assert.deepEqual(requestQuery, {});
    });
    await test("coordinator view hides fully covered duplicate requests but keeps unique courses", async () => {
      const term = "term-one";
      const courseA = "course-a";
      const courseB = "course-b";
      const courseC = "course-c";
      duplicateRows = [
        { _id: "approved-keeper", student: ids.first, academicTerm: term, requestStatus: "OPEN",
          decisionStatus: "APPROVED", submittedAt: new Date("2026-01-01"), requestedItems: [{ course: courseA }, { course: courseB }] },
        { _id: "pending-duplicate", student: ids.first, academicTerm: term, requestStatus: "OPEN",
          decisionStatus: "PENDING", submittedAt: new Date("2026-01-02"), requestedItems: [{ course: courseA }] },
        { _id: "partial-overlap", student: ids.first, academicTerm: term, requestStatus: "OPEN",
          decisionStatus: "PENDING", submittedAt: new Date("2026-01-03"), requestedItems: [{ course: courseA }, { course: courseC }] },
        { _id: "other-term", student: ids.first, academicTerm: "term-two", requestStatus: "OPEN",
          decisionStatus: "PENDING", submittedAt: new Date("2026-01-04"), requestedItems: [{ course: courseA }] },
        { _id: "rejected-duplicate", student: ids.first, academicTerm: term, requestStatus: "OPEN",
          decisionStatus: "REJECTED", submittedAt: new Date("2026-01-05"), requestedItems: [{ course: courseB }] },
      ];

      const all = await getExtraHoursRequests({ studentId: "01-00001" });
      const idsInView = all.map((request) => request.id);
      assert.ok(idsInView.includes("approved-keeper"));
      assert.ok(idsInView.includes("partial-overlap"));
      assert.ok(idsInView.includes("other-term"));
      assert.ok(!idsInView.includes("pending-duplicate"));
      assert.ok(!idsInView.includes("rejected-duplicate"));

      const pending = await getExtraHoursRequests({ studentId: "01-00001", decisionStatus: "PENDING" });
      assert.ok(!pending.some((request) => request.id === "pending-duplicate"),
        "filtering to pending must not expose a duplicate whose approved keeper is filtered out");
      assert.ok(pending.some((request) => request.id === "partial-overlap"));
      assert.ok(pending.some((request) => request.id === "other-term"));
      duplicateRows = [];
    });

    process.env.JWT_SECRET = "req85-isolated-test-secret";
    stub(User, "findById", (id) => queryResult({ _id: id, role: authRoles[id], accountStatus: "ACTIVE" }));
    const authRoles = Object.fromEntries(["COORDINATOR", "STUDENT", "ADVISOR", "ADMINISTRATOR"]
      .map((role, index) => [`64a0000000000000000000${String(index + 10)}`, role]));
    const app = express();
    app.use("/api/coordinator", require("../../src/routes/coordinatorRoutes"));
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/coordinator/extra-hours-requests`;
    const get = (query, role = "COORDINATOR") => fetch(`${baseUrl}?${query}`, {
      headers: role ? { Authorization: `Bearer ${jwt.sign({ id: Object.keys(authRoles).find((id) => authRoles[id] === role), role }, process.env.JWT_SECRET)}` } : {},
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
      assert.equal(studentQuery.studentId.source, "01-00001");
      assert.equal(requestQuery.decisionStatus, "PENDING");
    });
    await test("HTTP partial ID is trimmed and returns multiple students' matching requests", async () => {
      const response = await get(new URLSearchParams({ studentId: " 01- ", decisionStatus: "pending" }));
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).requests.map((row) => row.id), ["request1", "request3"]);
      assert.equal(studentQuery.studentId.source, "01-");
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
const integration = async () => {
  // This helper starts a disposable local replica set; it never uses Atlas.
  const oldSecret = process.env.JWT_SECRET;
  const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/slotChangeTestDb");
  const request = require("supertest");
  try {
    await startDb();
    const f = await seed();
    const advisor = await Advisor.findOne({ user: f.viewers.advisor.id });
    const studentIds = [f.students.s1.studentId, f.students.s2.studentId];
    assert.ok(studentIds.every((id) => id.startsWith("61-")));
    for (const [index, student] of [f.students.s1, f.students.s2].entries()) {
      await ExtraHoursRequest.create({
        student: student._id, requestingAdvisor: advisor._id, academicTerm: f.term._id,
        requestedItems: [{ course: f.courses.cX._id, requestedHours: 2,
          pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
        totalRequestedHours: 2, standardCreditHourAllowance: 18, totalAllowedCreditHours: 20,
        totalCost: 1600, decisionStatus: index ? "APPROVED" : "PENDING",
        eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false,
          graduatingWithinOneYear: false, currentCreditHours: 18, resultingCreditHours: 20,
          maximumCreditHours: 21, eligible: true },
      });
    }
    const before = await ExtraHoursRequest.find().sort({ _id: 1 }).lean();
    const app = buildApp();
    const get = (query, viewer = f.viewers.coordinator) => request(app)
      .get("/api/coordinator/extra-hours-requests").query(query).set("Authorization", bearer(viewer));
    const prefix = await get({ studentId: " 61- " });
    assert.equal(prefix.status, 200, JSON.stringify(prefix.body));
    assert.deepEqual(prefix.body.requests.map((row) => row.student.studentId).sort(), studentIds.sort());
    for (const studentId of studentIds) {
      for (const fragment of [studentId, studentId.slice(-5)]) {
        const response = await get({ studentId: fragment });
        assert.equal(response.status, 200);
        assert.deepEqual(response.body.requests.map((row) => row.student.studentId), [studentId]);
      }
    }
    const filtered = await get({ studentId: "61-", decisionStatus: "PENDING", settlementStatus: "NONE" });
    assert.equal(filtered.status, 200);
    assert.deepEqual(filtered.body.requests.map((row) => row.student.studentId), [f.students.s1.studentId]);
    assert.deepEqual((await get({ studentId: "99-" })).body, { requests: [] });
    assert.equal((await get({ studentId: "61-" }, f.viewers.student1)).status, 403);
    assert.equal((await get({ studentId: ".*" })).status, 400);
    assert.equal((await get({ studentId: "" })).body.requests.length, 2);
    assert.deepEqual(await ExtraHoursRequest.find().sort({ _id: 1 }).lean(), before);

    const originalPending = await ExtraHoursRequest.findOne({ student: f.students.s1._id, decisionStatus: "PENDING" })
      .select("_id").lean();
    const requestData = (courseIds, decisionStatus) => {
      const requestedItems = courseIds.map((course) => ({ course, requestedHours: 1,
        pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 800 }));
      const totalRequestedHours = requestedItems.reduce((total, item) => total + item.requestedHours, 0);
      const totalCost = requestedItems.reduce((total, item) => total + item.subtotal, 0);
      return {
        student: f.students.s1._id, requestingAdvisor: advisor._id, academicTerm: f.term._id,
        requestedItems, totalRequestedHours, standardCreditHourAllowance: 18,
        totalAllowedCreditHours: Math.max(18 + totalRequestedHours, 20), totalCost, decisionStatus,
        eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false,
          graduatingWithinOneYear: false, currentCreditHours: 18, resultingCreditHours: 20,
          maximumCreditHours: 21, eligible: true },
      };
    };
    const approvedKeeper = await ExtraHoursRequest.create(requestData([f.courses.cX._id], "APPROVED"));
    const partialOverlap = await ExtraHoursRequest.create(requestData([f.courses.cX._id, f.courses.cA._id], "PENDING"));
    const rejectedDuplicate = await ExtraHoursRequest.create(requestData([f.courses.cX._id], "REJECTED"));
    const beforeDuplicateViews = await ExtraHoursRequest.find().sort({ _id: 1 }).lean();
    const deduped = await get({ studentId: f.students.s1.studentId });
    assert.equal(deduped.status, 200);
    const dedupedIds = deduped.body.requests.map((row) => row.id);
    assert.ok(dedupedIds.includes(String(approvedKeeper._id)));
    assert.ok(dedupedIds.includes(String(partialOverlap._id)), "a request with a unique course stays visible");
    assert.ok(!dedupedIds.includes(String(originalPending._id)),
      "the pending duplicate is hidden when an approved request covers its course");
    assert.ok(!dedupedIds.includes(String(rejectedDuplicate._id)));
    const pendingOnly = await get({ studentId: f.students.s1.studentId, decisionStatus: "PENDING" });
    assert.ok(!pendingOnly.body.requests.some((row) => row.id === String(originalPending._id)),
      "status filters do not reveal duplicates whose keeper is filtered out");
    assert.ok(pendingOnly.body.requests.some((row) => row.id === String(partialOverlap._id)));
    assert.deepEqual(await ExtraHoursRequest.find().sort({ _id: 1 }).lean(), beforeDuplicateViews,
      "the coordinator view filters duplicates without changing persisted request or financial history");
    console.log("PASS Req85 MongoDB integration: persisted relationships, 61- prefix, full ID, suffix, filters, no match, clear, validation, authorization and read-only behavior");
  } finally {
    await stopDb();
    if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  }
};

main().then(() => process.argv.includes("--integration") ? integration() : undefined)
  .catch((error) => { console.error(error); process.exitCode = 1; });
