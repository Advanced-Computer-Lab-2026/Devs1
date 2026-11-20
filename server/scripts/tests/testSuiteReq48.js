#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 48: an Advisor or Coordinator approves (choosing the exact
// replacement slot) or rejects a slot-change request with an optional note.
// Approval rechecks capacity and clashes and updates the schedule and both
// slot capacities atomically. Runs against an in-memory MongoDB replica set.
const assert = require("node:assert/strict");
const request = require("supertest");
const {
  startDb, stopDb, buildApp, bearer, seed, counts, createRunner,
  lectureRequestBody, tutorialRequestBody, multiRowRequestBody, models,
} = require("./helpers/slotChangeTestDb");
const {
  createSlotChangeRequest, decideSlotChangeRequest, withdrawSlotChangeRequest, getMySlotChangeRequests,
} = require("../../src/services/slotChangeService");
const { compareSlotChangeRequest } = require("../../src/services/slotComparisonService");

const { SlotChangeRequest, Schedule } = models;
const URL = "/api/slot-change-requests";

(async () => {
  console.log("=== REQUIREMENT 48: APPROVE OR REJECT A SLOT-CHANGE REQUEST ===\n");
  const { test, finish } = createRunner("Requirement 48");
  await startDb();
  const app = buildApp();
  const decide = (viewer, id, body) => {
    const call = request(app).patch(`${URL}/${id}/decide`).send(body);
    return viewer ? call.set("Authorization", bearer(viewer)) : call;
  };
  const submit = async (f, viewer = f.viewers.student1, body = lectureRequestBody(f)) =>
    (await createSlotChangeRequest(viewer, body)).request.id;
  const replacement = (f, groupNumber, offering = f.offerings.offA) => ({ courseOffering: String(offering._id), groupNumber });
  const lectureCounts = async (f) => ({
    l1: (await counts(f.offerings.offA._id, "LECTURE", 1))[0],
    l2: (await counts(f.offerings.offA._id, "LECTURE", 2))[0],
  });
  let f;
  let id;

  try {
    // ---------------- Reject ----------------
    await test("assigned Advisor rejects with a response note (200)", async () => {
      f = await seed();
      id = await submit(f);
      const before = await lectureCounts(f);
      const res = await decide(f.viewers.advisor, id, { decision: "REJECTED", responseNote: " No seats on Tuesday " });
      assert.equal(res.status, 200);
      assert.equal(res.body.request.status, "REJECTED");
      const stored = await SlotChangeRequest.findById(id).lean();
      assert.equal(stored.status, "REJECTED");
      assert.equal(stored.responseNote, "No seats on Tuesday");
      assert.equal(String(stored.decidedBy), f.viewers.advisor.id);
      assert.ok(stored.decidedAt);
      assert.deepEqual(await lectureCounts(f), before);
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(schedule.entries[0].lectureGroupNumber, 1);
      assert.equal(schedule.version, 1);
    });

    await test("a decided request cannot be decided again (400)", async () => {
      const res = await decide(f.viewers.coordinator, id, { decision: "REJECTED" });
      assert.equal(res.status, 400);
      assert.match(res.body.message, /already been decided/);
      assert.equal((await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) })).status, 400);
    });

    await test("the response note is optional; Coordinator can reject any student's request", async () => {
      id = await submit(f, f.viewers.student2);
      const res = await decide(f.viewers.coordinator, id, { decision: "REJECTED" });
      assert.equal(res.status, 200);
      assert.equal((await SlotChangeRequest.findById(id).lean()).responseNote, undefined);
    });

    await test("withdrawn requests cannot be decided (400)", async () => {
      f = await seed();
      id = await submit(f);
      await withdrawSlotChangeRequest(f.viewers.student1, id);
      assert.equal((await decide(f.viewers.coordinator, id, { decision: "REJECTED" })).status, 400);
    });

    // ---------------- Authorization & validation ----------------
    await test("unassigned Advisor, Administrator, student and anonymous users cannot decide", async () => {
      f = await seed();
      id = await submit(f);
      assert.equal((await decide(f.viewers.otherAdvisor, id, { decision: "REJECTED" })).status, 403);
      assert.equal((await decide(f.viewers.otherAdvisor, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) })).status, 403);
      assert.equal((await decide(f.viewers.admin, id, { decision: "REJECTED" })).status, 403);
      assert.equal((await decide(f.viewers.student1, id, { decision: "REJECTED" })).status, 403);
      assert.equal((await decide(null, id, { decision: "REJECTED" })).status, 401);
      assert.equal((await SlotChangeRequest.findById(id).lean()).status, "PENDING");
    });

    const invalidBodies = [
      ["approval without a replacement slot", { decision: "APPROVED" }],
      ["rejection with a replacement slot", { decision: "REJECTED", replacementSlot: { courseOffering: "0".repeat(24), groupNumber: 2 } }],
      ["an unknown decision", { decision: "MAYBE" }],
      ["a missing decision", {}],
      ["a malformed replacement offering id", { decision: "APPROVED", replacementSlot: { courseOffering: "x", groupNumber: 2 } }],
      ["a replacement group number of 0", { decision: "APPROVED", replacementSlot: { courseOffering: "0".repeat(24), groupNumber: 0 } }],
      ["partial replacement slot details", { decision: "APPROVED", replacementSlot: { courseOffering: "0".repeat(24), groupNumber: 2, day: "TUESDAY" } }],
      ["a response note over 500 characters", { decision: "REJECTED", responseNote: "x".repeat(501) }],
    ];
    for (const [label, body] of invalidBodies) {
      await test(`Joi rejects ${label} (400)`, async () => {
        assert.equal((await decide(f.viewers.coordinator, id, body)).status, 400);
      });
    }

    await test("malformed and unknown request ids return 400 and 404", async () => {
      assert.equal((await decide(f.viewers.coordinator, "bad-id", { decision: "REJECTED" })).status, 400);
      assert.equal((await decide(f.viewers.coordinator, "0".repeat(24), { decision: "REJECTED" })).status, 404);
      assert.equal((await decide(f.viewers.coordinator, "0".repeat(24), { decision: "APPROVED", replacementSlot: replacement(f, 2) })).status, 404);
    });

    // ---------------- Approve ----------------
    await test("approval moves the student to the exact replacement slot and updates both capacities", async () => {
      f = await seed();
      id = await submit(f);
      const res = await decide(f.viewers.advisor, id, { decision: "APPROVED", replacementSlot: replacement(f, 2), responseNote: "Moved to group 2" });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(await lectureCounts(f), { l1: 4, l2: 10 });
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(schedule.entries[0].lectureGroupNumber, 2);
      assert.equal(schedule.entries[1].lectureGroupNumber, 1, "other courses unchanged");
      assert.equal(schedule.entries[2].tutorialGroupNumber, 1, "other components unchanged");
      assert.equal(schedule.version, 2);
      assert.equal(String(schedule.lastUpdatedBy), f.viewers.advisor.id);
      assert.equal(schedule.status, "READY_FOR_STUDENT_REVIEW", "stays in review until processed");
      const stored = await SlotChangeRequest.findById(id).lean();
      assert.equal(stored.status, "APPROVED");
      assert.equal(stored.responseNote, "Moved to group 2");
      assert.equal(String(stored.decidedBy), f.viewers.advisor.id);
      assert.deepEqual(
        { ...stored.requestedReplacementSlot, courseOffering: String(stored.requestedReplacementSlot.courseOffering) },
        { courseOffering: String(f.offerings.offA._id), groupNumber: 2, day: "TUESDAY", startTime: "08:15", endTime: "09:45", room: "H1" }
      );
      assert.equal(res.body.request.approvedReplacementSlot.groupNumber, 2);
      const other = await Schedule.findById(f.schedules.sch2._id).lean();
      assert.equal(other.entries[0].lectureGroupNumber, 1, "another student's schedule unchanged");
    });

    await test("regression (Req 41): the student sees the approved replacement slot and response", async () => {
      const [mine] = (await getMySlotChangeRequests(f.viewers.student1)).requests;
      assert.equal(mine.status, "APPROVED");
      assert.equal(mine.approvedReplacementSlot.groupNumber, 2);
      assert.equal(mine.approvedReplacementSlot.day, "TUESDAY");
      assert.equal(mine.responseNote, "Moved to group 2");
    });

    await test("regression (Req 47): comparison reflects the new slot after approval", async () => {
      const comparison = await compareSlotChangeRequest(f.viewers.coordinator, id);
      assert.equal(comparison.current.groupNumber, 2);
      assert.equal(comparison.scheduleVersion, 2);
      assert.equal(comparison.snapshotChanged, true);
    });

    await test("matching replacement slot details are accepted", async () => {
      f = await seed();
      id = await submit(f);
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED",
        replacementSlot: { ...replacement(f, 2), day: "TUESDAY", startTime: "08:15", endTime: "09:45", room: "H1" } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });

    await test("tutorial change only touches tutorial rows, not lecture rows with the same number", async () => {
      f = await seed();
      id = await submit(f, f.viewers.student1, tutorialRequestBody(f));
      const before = {
        l1: await counts(f.offerings.offT._id, "LECTURE", 1), l2: await counts(f.offerings.offT._id, "LECTURE", 2),
      };
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2, f.offerings.offT) });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 1), [4]);
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 2), [6]);
      assert.deepEqual(await counts(f.offerings.offT._id, "LECTURE", 1), before.l1);
      assert.deepEqual(await counts(f.offerings.offT._id, "LECTURE", 2), before.l2);
      const entry = (await Schedule.findById(f.schedules.sch1._id).lean()).entries[2];
      assert.equal(entry.tutorialGroupNumber, 2);
      assert.equal(entry.lectureGroupNumber, 1);
    });

    await test("a tutorial from another lecture group is approved without changing the lecture", async () => {
      f = await seed();
      id = await submit(f, f.viewers.student1, tutorialRequestBody(f));
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 3, f.offerings.offT) });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const saved = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(saved.entries[2].lectureGroupNumber, 1);
      assert.equal(saved.entries[2].tutorialGroupNumber, 3);
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 1), [4]);
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 3), [6]);
      assert.equal((await SlotChangeRequest.findById(id).lean()).requestedReplacementSlot.groupNumber, 3);
    });

    await test("processing accepts a cross-group tutorial after approval", async () => {
      const { getScheduleProcessingStatus, processAdvisingSchedule } = require("../../src/services/advisingScheduleProcessingService");
      const preview = await getScheduleProcessingStatus(f.viewers.coordinator, f.students.s1.studentId);
      assert.deepEqual(preview.validationIssues, []);
      assert.equal(preview.canProcess, true);
      const result = await processAdvisingSchedule(f.viewers.coordinator, f.students.s1.studentId, {
        academicTerm: String(f.term._id), version: 2,
      });
      assert.equal(result.schedule.status, "PROCESSED");
      assert.equal((await Schedule.findById(f.schedules.sch1._id).lean()).entries[2].tutorialGroupNumber, 3);
    });

    await test("a lab can move to a different group without moving its tutorial", async () => {
      f = await seed();
      await models.Course.updateOne({ _id: f.courses.cT._id }, { $set: { labHours: 2, creditHours: 6 } }, { runValidators: true });
      const offering = await models.CourseOffering.findById(f.offerings.offT._id);
      for (const [groupNumber, day] of [[1, "MONDAY"], [2, "TUESDAY"], [3, "WEDNESDAY"]]) {
        offering.groups.push({ type: "LAB", major: "CS", groupNumber, day,
          startTime: "10:00", endTime: "11:30", room: "c2.103",
          maximumCapacity: 10, assignedStudentCount: 5 });
      }
      await offering.save();
      await Schedule.updateMany({ _id: { $in: [f.schedules.sch1._id, f.schedules.sch2._id] } }, { $set: {
        "entries.2.labGroupNumber": 1, "entries.2.creditHours": 6, registeredCreditHours: 18,
      } }, { runValidators: true });
      const body = { course: String(f.courses.cT._id), componentType: "LAB",
        currentSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 1,
          day: "MONDAY", startTime: "10:00", endTime: "11:30", room: "c2.103" } };
      id = await submit(f, f.viewers.student1, body);
      const alternative = (await compareSlotChangeRequest(f.viewers.advisor, id)).alternatives
        .find((group) => group.groupNumber === 3);
      assert.equal(alternative.available, true);
      const res = await decide(f.viewers.advisor, id, { decision: "APPROVED",
        replacementSlot: replacement(f, 3, f.offerings.offT) });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const entry = (await Schedule.findById(f.schedules.sch1._id).lean()).entries[2];
      assert.equal(entry.lectureGroupNumber, 1);
      assert.equal(entry.tutorialGroupNumber, 1);
      assert.equal(entry.labGroupNumber, 3);
      assert.deepEqual(await counts(f.offerings.offT._id, "LAB", 1), [4]);
      assert.deepEqual(await counts(f.offerings.offT._id, "LAB", 3), [6]);
      const { getScheduleProcessingStatus } = require("../../src/services/advisingScheduleProcessingService");
      const preview = await getScheduleProcessingStatus(f.viewers.coordinator, f.students.s1.studentId);
      assert.equal(preview.canProcess, true, JSON.stringify(preview));
    });

    await test("a group with two weekly meetings updates the capacity of both rows", async () => {
      f = await seed();
      id = await submit(f, f.viewers.student1, multiRowRequestBody(f));
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2, f.offerings.offM) });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(await counts(f.offerings.offM._id, "LECTURE", 1), [4, 4]);
      assert.deepEqual(await counts(f.offerings.offM._id, "LECTURE", 2), [6, 6]);
    });

    // ---------------- Approval refusals (nothing may change) ----------------
    const refusals = [
      ["a full replacement group", 409, /full/, (f) => replacement(f, 3)],
      ["a replacement that clashes with another course", 409, /clashes.*CSEN 502|clashes.*CSEN502/, (f) => replacement(f, 4)],
      ["a group from another course's offering", 400, /same course offering/, (f) => replacement(f, 1, f.offerings.offX)],
      ["the student's current group", 400, /different from the current/, (f) => replacement(f, 1)],
      ["a group number that does not exist", 404, /No lecture group 9/, (f) => replacement(f, 9)],
      ["details that do not match the chosen group", 400, /do not match/, (f) => ({ ...replacement(f, 2), day: "FRIDAY", startTime: "08:15", endTime: "09:45", room: "H1" })],
    ];
    for (const [label, status, message, build] of refusals) {
      await test(`refuses ${label} (${status}) and changes nothing`, async () => {
        f = await seed();
        id = await submit(f);
        const before = await lectureCounts(f);
        const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: build(f) });
        assert.equal(res.status, status, JSON.stringify(res.body));
        assert.match(res.body.message, message);
        assert.deepEqual(await lectureCounts(f), before);
        assert.equal((await counts(f.offerings.offA._id, "LECTURE", 3))[0], 10);
        assert.equal((await SlotChangeRequest.findById(id).lean()).status, "PENDING");
        const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
        assert.equal(schedule.entries[0].lectureGroupNumber, 1);
        assert.equal(schedule.version, 1);
      });
    }

    await test("refuses approval once the schedule has left Ready for Student Review (409)", async () => {
      f = await seed();
      id = await submit(f);
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status: "PROCESSED" } });
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) });
      assert.equal(res.status, 409);
      assert.deepEqual(await lectureCounts(f), { l1: 5, l2: 9 });
    });

    await test("refuses approval if the student's slot changed after the request (409)", async () => {
      f = await seed();
      id = await submit(f);
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { "entries.0.lectureGroupNumber": 2 } });
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) });
      assert.equal(res.status, 409);
      assert.match(res.body.message, /changed since this request/);
    });

    await test("refuses approval if the current offering row changed after submission", async () => {
      f = await seed();
      id = await submit(f);
      const offering = await models.CourseOffering.findById(f.offerings.offA._id);
      offering.groups.find((row) => row.type === "LECTURE" && row.groupNumber === 1).room = "H2";
      await offering.save();
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) });
      assert.equal(res.status, 409);
      assert.match(res.body.message, /changed since this request/);
      assert.equal((await SlotChangeRequest.findById(id).lean()).status, "PENDING");
    });

    await test("refuses approval if the current group's seat count is already zero", async () => {
      f = await seed();
      id = await submit(f);
      await models.CourseOffering.updateOne({ _id: f.offerings.offA._id, "groups.groupNumber": 1 },
        { $set: { "groups.$.assignedStudentCount": 0 } });
      const res = await decide(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) });
      assert.equal(res.status, 409);
      assert.match(res.body.message, /out of sync/);
      assert.deepEqual(await lectureCounts(f), { l1: 0, l2: 9 });
      assert.equal((await Schedule.findById(f.schedules.sch1._id).lean()).entries[0].lectureGroupNumber, 1);
      assert.equal((await SlotChangeRequest.findById(id).lean()).status, "PENDING");
    });

    // ---------------- Concurrency ----------------
    await test("two approvals racing for the final seat: exactly one succeeds", async () => {
      f = await seed();
      const first = await submit(f, f.viewers.student1);
      const second = await submit(f, f.viewers.student2);
      const results = await Promise.allSettled([
        decideSlotChangeRequest(f.viewers.advisor, first, { decision: "APPROVED", replacementSlot: replacement(f, 2) }),
        decideSlotChangeRequest(f.viewers.coordinator, second, { decision: "APPROVED", replacementSlot: replacement(f, 2) }),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const rejected = results.find((r) => r.status === "rejected");
      assert.equal(rejected.reason.status, 409);
      assert.deepEqual(await lectureCounts(f), { l1: 4, l2: 10 });
      const groups = [
        (await Schedule.findById(f.schedules.sch1._id).lean()).entries[0].lectureGroupNumber,
        (await Schedule.findById(f.schedules.sch2._id).lean()).entries[0].lectureGroupNumber,
      ].sort();
      assert.deepEqual(groups, [1, 2]);
      const statuses = (await SlotChangeRequest.find({}).lean()).map((r) => r.status).sort();
      assert.deepEqual(statuses, ["APPROVED", "PENDING"]);
    });

    await test("the same request approved twice at once is applied once", async () => {
      f = await seed();
      id = await submit(f);
      const results = await Promise.allSettled([1, 2].map(() =>
        decideSlotChangeRequest(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) })));
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.deepEqual(await lectureCounts(f), { l1: 4, l2: 10 });
      assert.equal((await Schedule.findById(f.schedules.sch1._id).lean()).version, 2);
    });

    await test("approve racing with reject: exactly one decision wins", async () => {
      f = await seed();
      id = await submit(f);
      const results = await Promise.allSettled([
        decideSlotChangeRequest(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) }),
        decideSlotChangeRequest(f.viewers.advisor, id, { decision: "REJECTED" }),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const stored = await SlotChangeRequest.findById(id).lean();
      const moved = (await Schedule.findById(f.schedules.sch1._id).lean()).entries[0].lectureGroupNumber === 2;
      assert.equal(moved, stored.status === "APPROVED", "schedule matches the winning decision");
      assert.deepEqual(await lectureCounts(f), moved ? { l1: 4, l2: 10 } : { l1: 5, l2: 9 });
    });

    await test("withdraw racing with approval: final state is consistent", async () => {
      f = await seed();
      id = await submit(f);
      const results = await Promise.allSettled([
        withdrawSlotChangeRequest(f.viewers.student1, id),
        decideSlotChangeRequest(f.viewers.coordinator, id, { decision: "APPROVED", replacementSlot: replacement(f, 2) }),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const stored = await SlotChangeRequest.findById(id).lean();
      const moved = (await Schedule.findById(f.schedules.sch1._id).lean()).entries[0].lectureGroupNumber === 2;
      assert.equal(moved, stored.status === "APPROVED");
      assert.equal(Boolean(stored.withdrawnAt), stored.status === "WITHDRAWN");
    });

    await test("a stale withdrawal after a decision is refused (409) and does not overwrite it", async () => {
      f = await seed();
      id = await submit(f);
      const stale = await SlotChangeRequest.findById(id);
      await decideSlotChangeRequest(f.viewers.coordinator, id, { decision: "REJECTED" });
      stale.status = "WITHDRAWN";
      await assert.rejects(() => stale.save(), (error) => error.name === "VersionError");
      assert.equal((await SlotChangeRequest.findById(id).lean()).status, "REJECTED");
    });
  } finally {
    await stopDb();
    finish();
  }
})();
