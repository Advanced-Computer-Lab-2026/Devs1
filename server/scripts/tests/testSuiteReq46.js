#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 46: an Advisor or Coordinator selects a slot-change request from
// the search/filter results and opens its details. Runs against an in-memory MongoDB.
const assert = require("node:assert/strict");
const request = require("supertest");
const {
  startDb, stopDb, buildApp, bearer, seed, createRunner, lectureRequestBody,
} = require("./helpers/slotChangeTestDb");
const { createSlotChangeRequest, decideSlotChangeRequest } = require("../../src/services/slotChangeService");

const URL = "/api/slot-change-requests";

(async () => {
  console.log("=== REQUIREMENT 46: OPEN SLOT-CHANGE REQUEST DETAILS ===\n");
  const { test, finish } = createRunner("Requirement 46");
  await startDb();
  const app = buildApp();
  const get = (path, viewer) => {
    const call = request(app).get(`${URL}${path}`);
    return viewer ? call.set("Authorization", bearer(viewer)) : call;
  };
  let f;
  let id;

  try {
    f = await seed();
    id = (await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f))).request.id;

    await test("Coordinator selects a request from the search results and opens its details", async () => {
      const list = await get("?search=61-00001", f.viewers.coordinator);
      assert.equal(list.status, 200);
      const selected = list.body.requests.find((row) => row.id === id);
      assert.ok(selected, "request appears in search results");
      assert.equal(selected.assignedAdvisor.fullName, "Assigned Advisor");
      assert.ok(selected.assignedAdvisor.email);
      const res = await get(`/${selected.id}`, f.viewers.coordinator);
      assert.equal(res.status, 200);
      const details = res.body.request;
      assert.equal(details.id, id);
      assert.equal(details.student.studentId, "61-00001");
      assert.equal(details.student.fullName, "Advising One");
      assert.equal(details.course.code, selected.course.code);
      assert.equal(details.componentType, "LECTURE");
      assert.deepEqual(details.currentSlot, selected.currentSlot);
      assert.equal(details.preferenceNote, "Prefer group 2 on Tuesday");
      assert.equal(details.status, "PENDING");
      assert.ok(details.submittedAt);
      assert.equal(details.scheduleId, String(f.schedules.sch1._id));
      assert.equal(details.assignedAdvisor.fullName, "Assigned Advisor");
      assert.equal(details.decidedBy, null);
    });

    await test("details open from filter results too (status + course filters)", async () => {
      const list = await get(`?status=PENDING&course=${f.courses.cA._id}`, f.viewers.advisor);
      assert.equal(list.status, 200);
      assert.equal(list.body.count, 1);
      assert.equal((await get(`/${list.body.requests[0].id}`, f.viewers.advisor)).status, 200);
    });

    await test("the details contain every field shown in the list row", async () => {
      const list = await get("", f.viewers.coordinator);
      const row = list.body.requests.find((item) => item.id === id);
      const { request: details } = (await get(`/${id}`, f.viewers.coordinator)).body;
      for (const [key, value] of Object.entries(row)) assert.deepEqual(details[key], value, key);
    });

    await test("after a decision the details show the response note and who decided", async () => {
      await decideSlotChangeRequest(f.viewers.advisor, id, { decision: "REJECTED", responseNote: "Group 2 is full" });
      const { request: details } = (await get(`/${id}`, f.viewers.coordinator)).body;
      assert.equal(details.status, "REJECTED");
      assert.equal(details.responseNote, "Group 2 is full");
      assert.ok(details.decidedAt);
      assert.deepEqual(details.decidedBy, { fullName: "Assigned Advisor", email: details.decidedBy.email, role: "ADVISOR" });
    });

    await test("an Advisor not assigned to the student cannot open the details (403)", async () => {
      const res = await get(`/${id}`, f.viewers.otherAdvisor);
      assert.equal(res.status, 403);
      assert.equal(res.body.request, undefined);
    });

    await test("Administrators, students and anonymous users cannot open staff details", async () => {
      assert.equal((await get(`/${id}`, f.viewers.admin)).status, 403);
      assert.equal((await get(`/${id}`, f.viewers.student1)).status, 403);
      assert.equal((await get(`/${id}`, null)).status, 401);
    });

    await test("malformed id returns 400 and unknown id returns 404", async () => {
      const bad = await get("/not-an-id", f.viewers.coordinator);
      assert.equal(bad.status, 400);
      assert.equal(bad.body.errors[0].field, "requestId");
      assert.equal((await get(`/${"0".repeat(24)}`, f.viewers.coordinator)).status, 404);
    });

    await test("regression: GET /me still returns the student's own requests", async () => {
      const res = await get("/me", f.viewers.student1);
      assert.equal(res.status, 200);
      assert.equal(res.body.count, 1);
      assert.equal(res.body.requests[0].id, id);
    });

    await test("regression (Req 43): the list stays scoped to an Advisor's assigned students", async () => {
      assert.equal((await get("", f.viewers.otherAdvisor)).body.count, 0);
      assert.equal((await get("", f.viewers.advisor)).body.count, 1);
    });

    await test("Req 43: only Advisors and Coordinators may list requests", async () => {
      assert.equal((await get("", f.viewers.coordinator)).body.count, 1);
      assert.equal((await get("", f.viewers.admin)).status, 403);
      assert.equal((await get("", f.viewers.student1)).status, 403);
      assert.equal((await get("", null)).status, 401);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
