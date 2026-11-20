#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 40: an Advising Student requests a change to one assigned
// lecture, tutorial or lab slot while the schedule is Ready for Student Review
// and before the advising deadline. Runs against an in-memory MongoDB.
const assert = require("node:assert/strict");
const request = require("supertest");
const {
  startDb, stopDb, buildApp, bearer, seed, createRunner, lectureRequestBody, tutorialRequestBody, models, DAY,
} = require("./helpers/slotChangeTestDb");
const { createSlotChangeRequest, getMySlotChangeRequests } = require("../../src/services/slotChangeService");

const { SlotChangeRequest, Schedule, AcademicTerm } = models;
const URL = "/api/slot-change-requests";

(async () => {
  console.log("=== REQUIREMENT 40: REQUEST A SLOT CHANGE ===\n");
  const { test, finish } = createRunner("Requirement 40");
  await startDb();
  const app = buildApp();
  const post = (viewer, body) => {
    const call = request(app).post(URL).send(body);
    return viewer ? call.set("Authorization", bearer(viewer)) : call;
  };
  let f;

  try {
    await test("advising student submits a request with a preference note (201, stored as Pending)", async () => {
      f = await seed();
      const res = await post(f.viewers.student1, lectureRequestBody(f));
      assert.equal(res.status, 201);
      assert.equal(res.body.request.status, "PENDING");
      const stored = await SlotChangeRequest.findById(res.body.request.id).lean();
      assert.equal(stored.status, "PENDING");
      assert.equal(String(stored.student), String(f.students.s1._id));
      assert.equal(String(stored.schedule), String(f.schedules.sch1._id));
      assert.equal(String(stored.course), String(f.courses.cA._id));
      assert.equal(stored.componentType, "LECTURE");
      assert.equal(stored.currentSlot.groupNumber, 1);
      assert.equal(stored.currentSlot.day, "MONDAY");
      assert.equal(stored.preferenceNote, "Prefer group 2 on Tuesday");
    });

    await test("the student cannot change the slot directly: schedule and status are unchanged", async () => {
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(schedule.status, "READY_FOR_STUDENT_REVIEW");
      assert.equal(schedule.entries[0].lectureGroupNumber, 1);
      assert.equal(schedule.version, 1);
    });

    await test("preference note is optional; tutorial slots can be requested", async () => {
      const res = await post(f.viewers.student1, tutorialRequestBody(f));
      assert.equal(res.status, 201);
      const stored = await SlotChangeRequest.findById(res.body.request.id).lean();
      assert.equal(stored.componentType, "TUTORIAL");
      assert.equal(stored.preferenceNote, undefined);
    });

    await test("a second Pending request for the same slot is rejected (409)", async () => {
      const res = await post(f.viewers.student1, lectureRequestBody(f));
      assert.equal(res.status, 409);
      assert.match(res.body.message, /already have a pending/i);
    });

    await test("a new request is allowed once the earlier one is no longer Pending", async () => {
      await SlotChangeRequest.updateMany({ student: f.students.s1._id, componentType: "LECTURE" }, { $set: { status: "REJECTED" } });
      assert.equal((await post(f.viewers.student1, lectureRequestBody(f))).status, 201);
    });

    await test("simultaneous duplicate submissions create exactly one request", async () => {
      f = await seed();
      const results = await Promise.allSettled([1, 2, 3].map(() => createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f))));
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(await SlotChangeRequest.countDocuments({ student: f.students.s1._id, status: "PENDING" }), 1);
    });

    await test("a schedule changed between snapshot validation and submission cannot create a stale request", async () => {
      f = await seed();
      const originalUpdate = Schedule.updateOne;
      let changed = false;
      Schedule.updateOne = async function (...args) {
        if (!changed && args[2]?.session) {
          changed = true;
          await originalUpdate.call(this, { _id: f.schedules.sch1._id }, {
            $set: { "entries.0.lectureGroupNumber": 2 }, $inc: { version: 1 },
          }, { runValidators: true });
        }
        return originalUpdate.apply(this, args);
      };
      try {
        const res = await post(f.viewers.student1, lectureRequestBody(f));
        assert.equal(res.status, 409, JSON.stringify(res.body));
        assert.equal(await SlotChangeRequest.countDocuments(), 0);
      } finally {
        Schedule.updateOne = originalUpdate;
      }
    });

    for (const status of ["DRAFT", "PROCESSED", "REOPENED", "CHANGE_REQUEST_PENDING"]) {
      await test(`blocked while the schedule is ${status} (403)`, async () => {
        f = await seed({ scheduleStatus: status });
        const res = await post(f.viewers.student1, lectureRequestBody(f));
        assert.equal(res.status, 403);
        assert.match(res.body.message, /Ready for Student Review/);
        assert.equal(await SlotChangeRequest.countDocuments(), 0);
      });
    }

    await test("blocked after the advising deadline (403, DEADLINE_PASSED)", async () => {
      f = await seed({ deadlineOffsetDays: -1 });
      const res = await post(f.viewers.student1, lectureRequestBody(f));
      assert.equal(res.status, 403);
      assert.equal(res.body.code, "DEADLINE_PASSED");
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await test("blocked before advising starts (403, PERIOD_NOT_STARTED)", async () => {
      f = await seed();
      await AcademicTerm.updateOne({ _id: f.term._id }, { $set: {
        advisingStartDate: new Date(Date.now() + DAY),
      } }, { runValidators: true });
      const res = await post(f.viewers.student1, lectureRequestBody(f));
      assert.equal(res.status, 403);
      assert.equal(res.body.code, "PERIOD_NOT_STARTED");
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await test("missing schedule returns 404 without storing a request", async () => {
      f = await seed();
      await Schedule.deleteOne({ _id: f.schedules.sch1._id });
      assert.equal((await post(f.viewers.student1, lectureRequestBody(f))).status, 404);
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await test("uses the current term even when a later term already exists", async () => {
      f = await seed();
      const now = Date.now();
      await AcademicTerm.create({
        academicYear: "2026/2027", season: "SPRING",
        termStartDate: new Date(now + 100 * DAY), termEndDate: new Date(now + 200 * DAY),
        teachingStartDate: new Date(now + 101 * DAY), teachingEndDate: new Date(now + 190 * DAY),
        registrationStartDate: new Date(now + 50 * DAY), registrationEndDate: new Date(now + 60 * DAY),
        advisingDeadline: new Date(now + 99 * DAY), wholeScheduleSwapDeadline: new Date(now + 120 * DAY),
      });
      assert.equal((await post(f.viewers.student1, lectureRequestBody(f))).status, 201);
    });

    await test("normal students, staff and anonymous users cannot submit", async () => {
      assert.equal((await post(f.viewers.normal, lectureRequestBody(f))).status, 403);
      assert.equal((await post(f.viewers.advisor, lectureRequestBody(f))).status, 403);
      assert.equal((await post(f.viewers.coordinator, lectureRequestBody(f))).status, 403);
      assert.equal((await post(null, lectureRequestBody(f))).status, 401);
    });

    const invalidBodies = [
      ["missing course", (b) => { delete b.course; }],
      ["malformed course id", (b) => { b.course = "abc"; }],
      ["invalid component type", (b) => { b.componentType = "SEMINAR"; }],
      ["missing current slot", (b) => { delete b.currentSlot; }],
      ["current slot without a group number", (b) => { delete b.currentSlot.groupNumber; }],
      ["group number 0", (b) => { b.currentSlot.groupNumber = 0; }],
      ["preference note over 1000 characters", (b) => { b.preferenceNote = "x".repeat(1001); }],
      ["student-selected replacement slot", (b) => { b.requestedReplacementSlot = { courseOffering: b.currentSlot.courseOffering, groupNumber: 2 }; }],
      ["unexpected body field", (b) => { b.status = "APPROVED"; }],
    ];
    for (const [label, mutate] of invalidBodies) {
      await test(`Joi rejects ${label} (400)`, async () => {
        const body = lectureRequestBody(f);
        mutate(body);
        const res = await post(f.viewers.student1, body);
        assert.equal(res.status, 400);
        assert.ok(Array.isArray(res.body.errors));
      });
    }

    await test("Mongoose rejects an invalid snapshot group or oversized note even outside the API", async () => {
      const base = {
        student: f.students.s1._id, schedule: f.schedules.sch1._id, course: f.courses.cA._id,
        componentType: "LECTURE", currentSlot: lectureRequestBody(f).currentSlot,
      };
      const badGroup = new SlotChangeRequest({ ...base, currentSlot: { ...base.currentSlot, groupNumber: 0 } });
      await assert.rejects(() => badGroup.validate(), /groupNumber/);
      const badNote = new SlotChangeRequest({ ...base, preferenceNote: "x".repeat(1001) });
      await assert.rejects(() => badNote.validate(), /preferenceNote/);
    });

    const mismatches = [
      ["a component the student does not have (LAB)", (b) => { b.componentType = "LAB"; }],
      ["the wrong component type for the group (TUTORIAL on a lecture-only course)", (b) => { b.componentType = "TUTORIAL"; }],
      ["a group the student is not in", (b) => { b.currentSlot.groupNumber = 2; }],
      ["another course's offering", (b) => { b.currentSlot.courseOffering = String(f.offerings.offB._id); }],
      ["a course that is not in the schedule", (b) => { b.course = String(f.courses.cX._id); }],
      ["a wrong day", (b) => { b.currentSlot.day = "FRIDAY"; }],
      ["a wrong room", (b) => { b.currentSlot.room = "H9"; }],
      ["a wrong time", (b) => { Object.assign(b.currentSlot, { startTime: "15:45", endTime: "17:15" }); }],
    ];
    for (const [label, mutate] of mismatches) {
      await test(`rejects ${label} (400, nothing stored)`, async () => {
        f = await seed();
        const body = lectureRequestBody(f);
        mutate(body);
        const res = await post(f.viewers.student1, body);
        assert.equal(res.status, 400);
        assert.equal(await SlotChangeRequest.countDocuments(), 0);
      });
    }

    await test("regression (Req 41): the new request appears in the student's own list", async () => {
      f = await seed();
      await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f));
      const mine = await getMySlotChangeRequests(f.viewers.student1);
      assert.equal(mine.count, 1);
      assert.equal(mine.requests[0].status, "PENDING");
      assert.equal(mine.requests[0].preferenceNote, "Prefer group 2 on Tuesday");
      assert.equal((await getMySlotChangeRequests(f.viewers.student2)).count, 0);
    });

    await test("regression (Req 42): the new request can be withdrawn, then re-submitted", async () => {
      const [pending] = (await getMySlotChangeRequests(f.viewers.student1)).requests;
      const res = await request(app).post(`${URL}/${pending.id}/withdraw`).set("Authorization", bearer(f.viewers.student1));
      assert.equal(res.status, 200);
      assert.equal(res.body.request.status, "WITHDRAWN");
      assert.equal((await post(f.viewers.student1, lectureRequestBody(f))).status, 201);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
