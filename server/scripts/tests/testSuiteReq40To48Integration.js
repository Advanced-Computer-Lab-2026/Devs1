#!/usr/bin/env node
// One real route-to-MongoDB journey across requirements 40–48, including the
// replacement decision needed to prove the comparison can be acted on.
const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed, counts, createRunner,
  tutorialRequestBody, lectureRequestBody, models } = require("./helpers/slotChangeTestDb");

const BASE = "/api/slot-change-requests";
const { Schedule, SlotChangeRequest } = models;
const Notification = require("../../src/models/Notification");

(async () => {
  const { test, finish } = createRunner("Requirements 40–48 integration");
  await startDb();
  const app = buildApp();
  const call = (method, path, viewer, body) => {
    const result = request(app)[method](path);
    if (viewer) result.set("Authorization", bearer(viewer));
    return body ? result.send(body) : result;
  };
  try {
    const f = await seed();
    let id;
    await test("40: student submits a tutorial request and cannot directly change the schedule", async () => {
      const res = await call("post", BASE, f.viewers.student1, tutorialRequestBody(f));
      assert.equal(res.status, 201, JSON.stringify(res.body));
      id = res.body.request.id;
      assert.equal(res.body.request.status, "PENDING");
      assert.equal((await Schedule.findById(f.schedules.sch1._id).lean()).entries[2].tutorialGroupNumber, 1);
    });
    await test("41: only the student sees their request in personal history", async () => {
      const own = await call("get", `${BASE}/me`, f.viewers.student1);
      assert.equal(own.status, 200);
      assert.deepEqual(own.body.requests.map((item) => item.id), [id]);
      assert.equal((await call("get", `${BASE}/me`, f.viewers.student2)).body.count, 0);
    });
    await test("43: Advisor scope, Coordinator access and role restrictions", async () => {
      assert.equal((await call("get", BASE, f.viewers.advisor)).body.count, 1);
      assert.equal((await call("get", BASE, f.viewers.otherAdvisor)).body.count, 0);
      assert.equal((await call("get", BASE, f.viewers.coordinator)).body.count, 1);
      assert.equal((await call("get", BASE, f.viewers.admin)).status, 403);
      assert.equal((await call("get", BASE, null)).status, 401);
    });
    await test("44: ID, name and course-code searches find the same scoped request", async () => {
      for (const search of ["61-00001", "Advising One", "CSEN503"]) {
        const res = await call("get", `${BASE}?search=${encodeURIComponent(search)}`, f.viewers.advisor);
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.requests.map((item) => item.id), [id]);
      }
    });
    await test("45: status, Advisor, course and date filters compose", async () => {
      const stored = await SlotChangeRequest.findById(id).lean();
      const date = stored.submittedAt.toISOString().slice(0, 10);
      const advisorId = (await models.Advisor.findOne({ user: f.viewers.advisor.id }).lean())._id;
      const query = new URLSearchParams({ status: "PENDING", advisor: String(advisorId),
        course: f.courses.cT.code, submissionDate: date });
      const res = await call("get", `${BASE}?${query}`, f.viewers.coordinator);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.requests.map((item) => item.id), [id], JSON.stringify(res.body));
    });
    await test("46: selecting the result opens its real details", async () => {
      const res = await call("get", `${BASE}/${id}`, f.viewers.advisor);
      assert.equal(res.status, 200);
      assert.equal(res.body.request.course.code, f.courses.cT.code, JSON.stringify(res.body));
      assert.equal(res.body.request.currentSlot.groupNumber, 1);
      assert.equal((await call("get", `${BASE}/${id}`, f.viewers.otherAdvisor)).status, 403);
    });
    await test("47: another lecture group's tutorial is available with live seats and no clash", async () => {
      const res = await call("get", `${BASE}/${id}/comparison`, f.viewers.coordinator);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const group = res.body.alternatives.find((item) => item.groupNumber === 3);
      assert.equal(group.available, true);
      assert.equal(group.remainingSeats, 5);
      assert.deepEqual(group.restrictions, []);
      assert.deepEqual(group.clashes, []);
    });
    await test("48: approval persists the cross-group move, response and both seat counts", async () => {
      const res = await call("patch", `${BASE}/${id}/decide`, f.viewers.advisor, {
        decision: "APPROVED", replacementSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 3 },
        responseNote: "Moved to tutorial group 3",
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.request.approvedReplacementSlot.groupNumber, 3);
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(schedule.entries[2].lectureGroupNumber, 1);
      assert.equal(schedule.entries[2].tutorialGroupNumber, 3);
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 1), [4]);
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 3), [6]);
      const mine = await call("get", `${BASE}/me`, f.viewers.student1);
      assert.equal(mine.body.requests[0].status, "APPROVED");
      assert.equal(mine.body.requests[0].responseNote, "Moved to tutorial group 3");
    });
    await test("48: another unresolved request blocks processing after an approval", async () => {
      const created = await call("post", BASE, f.viewers.student1, lectureRequestBody(f));
      assert.equal(created.status, 201);
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(schedule.status, "READY_FOR_STUDENT_REVIEW");
      const processed = await call("post", "/api/advising-students/61-00001/schedule/process", f.viewers.coordinator,
        { academicTerm: String(f.term._id), version: schedule.version });
      assert.equal(processed.status, 409);
      assert.match(processed.body.message, /slot-change request/);
      assert.equal((await call("post", `${BASE}/${created.body.request.id}/withdraw`, f.viewers.student1)).status, 200);
    });
    await test("40–48 with processing: the approved schedule stays valid and visible", async () => {
      const preview = await call("get", "/api/advising-students/61-00001/schedule/processing", f.viewers.coordinator);
      assert.equal(preview.status, 200);
      assert.equal(preview.body.canProcess, true, JSON.stringify(preview.body));
      const processed = await call("post", "/api/advising-students/61-00001/schedule/process", f.viewers.coordinator,
        { academicTerm: String(f.term._id), version: 2 });
      assert.equal(processed.status, 200, JSON.stringify(processed.body));
      const studentView = await call("get", "/api/schedules/me/current", f.viewers.student1);
      assert.equal(studentView.status, 200);
      assert.equal(studentView.body.status, "PROCESSED");
      assert.equal(studentView.body.courses.find((course) => course.courseId === String(f.courses.cT._id))?.tutorialGroupNumber,
        3, JSON.stringify(studentView.body.courses));
      assert.equal((await call("post", BASE, f.viewers.student1, tutorialRequestBody(f))).status, 403);
    });
    await test("42 and 48: another student withdraws a pending request, then may submit again and receive a rejection", async () => {
      const first = await call("post", BASE, f.viewers.student2, lectureRequestBody(f));
      assert.equal(first.status, 201);
      const firstId = first.body.request.id;
      const withdrawn = await call("post", `${BASE}/${firstId}/withdraw`, f.viewers.student2);
      assert.equal(withdrawn.status, 200);
      assert.equal(await Notification.countDocuments({ recipient: f.viewers.advisor.id,
        type: "SLOT_CHANGE_WITHDRAWN", "relatedEntity.entityId": firstId }), 1);
      assert.equal((await call("post", `${BASE}/${firstId}/withdraw`, f.viewers.student2)).status, 400);
      const second = await call("post", BASE, f.viewers.student2, lectureRequestBody(f));
      assert.equal(second.status, 201);
      const rejected = await call("patch", `${BASE}/${second.body.request.id}/decide`, f.viewers.coordinator,
        { decision: "REJECTED", responseNote: "No suitable time this week" });
      assert.equal(rejected.status, 200);
      const history = (await call("get", `${BASE}/me`, f.viewers.student2)).body.requests;
      assert.deepEqual(new Set(history.map((item) => item.status)), new Set(["WITHDRAWN", "REJECTED"]));
      assert.equal(history.find((item) => item.status === "REJECTED").responseNote, "No suitable time this week");
    });
  } finally {
    await stopDb();
    finish();
  }
})();
