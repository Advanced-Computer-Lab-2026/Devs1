#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 81: an Advisor or Coordinator processes a valid advising schedule;
// unresolved slot-change requests, approvals and payment choices block it.
// Requirement 82: a processed schedule is reopened to Draft with a required reason
// and hidden from the student. Runs against an in-memory MongoDB replica set.
const assert = require("node:assert/strict");
const request = require("supertest");
const {
  startDb, stopDb, buildApp, bearer, seed, createRunner, lectureRequestBody, models,
} = require("./helpers/slotChangeTestDb");
const { createSlotChangeRequest, decideSlotChangeRequest } = require("../../src/services/slotChangeService");
const { processAdvisingSchedule } = require("../../src/services/advisingScheduleProcessingService");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const Notification = require("../../src/models/Notification");

const { Schedule, Advisor, SlotChangeRequest, CourseOffering } = models;
const STUDENT = "61-00001";
const base = `/api/advising-students/${STUDENT}/schedule`;

(async () => {
  console.log("=== REQUIREMENTS 81 & 82: PROCESS AND REOPEN ADVISING SCHEDULES ===\n");
  const { test, finish } = createRunner("Requirements 81 & 82");
  await startDb();
  const app = buildApp();
  let f;
  const call = (method, path, viewer, body) => {
    const req = request(app)[method](path);
    if (viewer) req.set("Authorization", bearer(viewer));
    return body ? req.send(body) : req;
  };
  const status = (viewer = f.viewers.coordinator) => call("get", `${base}/processing`, viewer);
  const processBody = (extra = {}) => ({ academicTerm: String(f.term._id), version: 1, ...extra });
  const process = (viewer, body = processBody()) => call("post", `${base}/process`, viewer, body);
  const reopen = (viewer, body) => call("post", `${base}/reopen`, viewer, body);
  const schedule = () => Schedule.findById(f.schedules.sch1._id).lean();
  const studentView = () => call("get", "/api/schedules/me/current", f.viewers.student1);
  const advisorDoc = async () => Advisor.findOne({ user: f.viewers.advisor.id }).lean();
  const extraHours = async (fields) => ExtraHoursRequest.create({
    student: f.students.s1._id, requestingAdvisor: (await advisorDoc())._id, academicTerm: f.term._id,
    requestedItems: [{ course: f.courses.cX._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
    totalRequestedHours: 2, standardCreditHourAllowance: 18, bachelorProjectCompanion: false, totalAllowedCreditHours: 20,
    totalCost: 1600, eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 18,
      resultingCreditHours: 20, maximumCreditHours: 21, eligible: true },
    requestStatus: "OPEN", decisionStatus: "PENDING", settlementStatus: "NONE", ...fields,
  });

  try {
    // ---------------- Requirement 81: success ----------------
    await test("processing status reports a valid, unblocked review-ready schedule", async () => {
      f = await seed();
      const res = await status();
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.schedule.status, "READY_FOR_STUDENT_REVIEW");
      assert.equal(res.body.schedule.version, 1);
      assert.equal(res.body.canProcess, true);
      assert.equal(res.body.canReopen, false);
      assert.deepEqual(res.body.blockers, []);
      assert.deepEqual(res.body.validationIssues, []);
    });

    await test("Coordinator processes the schedule: final, versioned and attributed", async () => {
      const before = await CourseOffering.find().lean();
      const res = await process(f.viewers.coordinator);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.schedule.status, "PROCESSED");
      const saved = await schedule();
      assert.equal(saved.status, "PROCESSED");
      assert.equal(saved.version, 2);
      assert.ok(saved.processedAt);
      assert.equal(String(saved.lastUpdatedBy), f.viewers.coordinator.id);
      assert.equal(saved.entries[0].lectureGroupNumber, 1, "entries unchanged");
      assert.deepEqual(await CourseOffering.find().lean(), before, "seat counts unchanged");
      assert.equal((await Schedule.findById(f.schedules.sch2._id).lean()).status, "READY_FOR_STUDENT_REVIEW", "other student untouched");
      assert.equal(await Notification.countDocuments({ recipient: f.viewers.advisor.id, type: "ADVISEE_SCHEDULE_PROCESSED",
        "relatedEntity.entityId": saved._id }), 1);
      assert.equal(await Notification.countDocuments({ recipient: f.viewers.coordinator.id, type: "ADVISEE_SCHEDULE_PROCESSED",
        "relatedEntity.entityId": saved._id }), 0);
    });

    await test("after processing the student can view and download the final schedule", async () => {
      const view = await studentView();
      assert.equal(view.status, 200);
      assert.equal(view.body.status, "PROCESSED");
      assert.ok(view.body.weeklyActivities.length > 0);
      const pdf = await call("get", "/api/schedules/me/current/pdf", f.viewers.student1);
      assert.equal(pdf.status, 200, pdf.text?.slice(0, 200));
      assert.match(pdf.headers["content-type"], /pdf/);
    });

    await test("after processing the student cannot submit a slot-change request", async () => {
      const res = await call("post", "/api/slot-change-requests", f.viewers.student1, lectureRequestBody(f));
      assert.equal(res.status, 403);
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await test("processing again is refused (409)", async () => {
      const res = await process(f.viewers.coordinator, processBody({ version: 2 }));
      assert.equal(res.status, 409);
      assert.match(res.body.message, /already been processed/);
    });

    await test("any active Advisor may process (same access as other draft actions)", async () => {
      f = await seed();
      assert.equal((await process(f.viewers.otherAdvisor)).status, 200);
    });

    // ---------------- Requirement 81: blockers ----------------
    await test("a Pending slot-change request blocks processing; resolving it unblocks", async () => {
      f = await seed();
      const { request: pending } = await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f));
      const st = await status();
      assert.equal(st.body.canProcess, false);
      assert.deepEqual(st.body.blockers.map((item) => item.type), ["SLOT_CHANGE_PENDING"]);
      const res = await process(f.viewers.coordinator);
      assert.equal(res.status, 409);
      assert.deepEqual(res.body.blockers.map((item) => item.type), ["SLOT_CHANGE_PENDING"]);
      assert.equal((await schedule()).status, "READY_FOR_STUDENT_REVIEW");
      await decideSlotChangeRequest(f.viewers.coordinator, pending.id, { decision: "REJECTED" });
      assert.equal((await process(f.viewers.coordinator)).status, 200);
    });

    await test("an approved slot change bumps the version; processing must use the new one", async () => {
      f = await seed();
      const { request: pending } = await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f));
      await decideSlotChangeRequest(f.viewers.coordinator, pending.id, {
        decision: "APPROVED", replacementSlot: { courseOffering: String(f.offerings.offA._id), groupNumber: 2 } });
      assert.equal((await process(f.viewers.coordinator)).status, 409, "stale version refused");
      const res = await process(f.viewers.coordinator, processBody({ version: 2 }));
      assert.equal(res.status, 200);
      assert.equal((await schedule()).entries[0].lectureGroupNumber, 2);
    });

    await test("a pending mandatory-course removal (required approval) blocks processing", async () => {
      f = await seed();
      await MandatoryCourseRemovalRequest.create({ student: f.students.s1._id, advisor: (await advisorDoc())._id,
        course: f.courses.cA._id, reasonType: "OTHER", reason: "Test", status: "PENDING" });
      const res = await process(f.viewers.coordinator);
      assert.equal(res.status, 409);
      assert.deepEqual(res.body.blockers.map((item) => item.type), ["MANDATORY_REMOVAL_PENDING"]);
    });

    await test("an extra-hours request awaiting the Coordinator's decision blocks processing", async () => {
      f = await seed();
      await extraHours({});
      const res = await process(f.viewers.coordinator);
      assert.equal(res.status, 409);
      assert.deepEqual(res.body.blockers.map((item) => item.type), ["EXTRA_HOURS_APPROVAL_PENDING"]);
    });

    await test("an approved extra-hours request awaiting the student's payment choice blocks processing", async () => {
      f = await seed();
      const req = await extraHours({ decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE" });
      const res = await process(f.viewers.coordinator);
      assert.equal(res.status, 409);
      assert.deepEqual(res.body.blockers.map((item) => item.type), ["PAYMENT_CHOICE_PENDING"]);
      await ExtraHoursRequest.updateOne({ _id: req._id }, { $set: { settlementStatus: "PAID" } });
      assert.equal((await process(f.viewers.coordinator)).status, 200, "a settled payment no longer blocks");
    });

    await test("a failed gateway payment blocks processing until a successful Req94 retry", async () => {
      f = await seed();
      const previousAttemptReference = "GATEWAY-FAILED-REQ94";
      const req = await extraHours({
        decisionStatus: "APPROVED",
        settlementStatus: "FAILED",
        settlementOption: "GATEWAY",
        settlementIntent: "PAY_NOW",
        paymentAttempts: [{ method: "GATEWAY", status: "FAILED", transactionReference: previousAttemptReference }],
      });
      const blocked = await process(f.viewers.coordinator);
      assert.equal(blocked.status, 409);
      assert.deepEqual(blocked.body.blockers.map((item) => item.type), ["GATEWAY_PAYMENT_PENDING"]);

      const originalNodeEnv = globalThis.process.env.NODE_ENV;
      globalThis.process.env.NODE_ENV = "test";
      try {
        const retried = await call("post",
          `/api/advising-students/me/extra-hours-requests/${req._id}/gateway-sandbox-attempts`,
          f.viewers.student1,
          { outcome: "SUCCESS", previousAttemptReference }
        );
        assert.equal(retried.status, 200, JSON.stringify(retried.body));
        assert.equal(retried.body.payment.status, "PAID");
      } finally {
        if (originalNodeEnv === undefined) delete globalThis.process.env.NODE_ENV;
        else globalThis.process.env.NODE_ENV = originalNodeEnv;
      }

      assert.equal((await process(f.viewers.coordinator)).status, 200, "the completed gateway retry clears the blocker");
    });

    await test("resolved or withdrawn requests do not block", async () => {
      f = await seed();
      await extraHours({ decisionStatus: "REJECTED" });
      await extraHours({ requestStatus: "WITHDRAWN" });
      await MandatoryCourseRemovalRequest.create({ student: f.students.s1._id, advisor: (await advisorDoc())._id,
        course: f.courses.cA._id, reasonType: "OTHER", reason: "Test", status: "REJECTED",
        responseNote: "Course stays mandatory.", decidedBy: f.viewers.coordinator.id, decidedAt: new Date() });
      assert.equal((await process(f.viewers.coordinator)).status, 200);
    });

    // ---------------- Requirement 81: validity ----------------
    const invalid = [
      ["a required tutorial with no group assigned", "MISSING_SLOT", { $unset: { "entries.2.tutorialGroupNumber": "" } }],
      ["an assigned group that is no longer offered", "MISSING_SLOT", { $set: { "entries.0.lectureGroupNumber": 9 } }],
      ["a timetable clash", "CLASH", { $set: { "entries.0.lectureGroupNumber": 4 } }],
    ];
    for (const [label, type, update] of invalid) {
      await test(`refuses ${label} (409, ${type}) and leaves the schedule unchanged`, async () => {
        f = await seed();
        await Schedule.updateOne({ _id: f.schedules.sch1._id }, update);
        const st = await status();
        assert.equal(st.body.canProcess, false);
        assert.ok(st.body.validationIssues.some((issue) => issue.type === type), JSON.stringify(st.body.validationIssues));
        const res = await process(f.viewers.coordinator);
        assert.equal(res.status, 409);
        assert.ok(res.body.validationIssues.some((issue) => issue.type === type));
        assert.equal((await schedule()).status, "READY_FOR_STUDENT_REVIEW");
      });
    }

    await test("refuses an unpublished offering (409, UNPUBLISHED_OFFERING)", async () => {
      f = await seed();
      await CourseOffering.updateOne({ _id: f.offerings.offB._id }, { $set: { publicationStatus: "UNPUBLISHED" } });
      const res = await process(f.viewers.coordinator);
      assert.equal(res.status, 409);
      assert.deepEqual(res.body.validationIssues.map((issue) => issue.type), ["UNPUBLISHED_OFFERING"]);
    });

    for (const draftStatus of ["DRAFT", "NOT_STARTED"]) {
      await test(`a ${draftStatus} schedule cannot be processed (409)`, async () => {
        f = await seed({ scheduleStatus: draftStatus });
        const st = await status();
        assert.equal(st.body.canProcess, false);
        const res = await process(f.viewers.coordinator);
        assert.equal(res.status, 409);
        assert.match(res.body.message, /Ready for Student Review/);
      });
    }

    await test("stale version and changed term are refused (409)", async () => {
      f = await seed();
      assert.equal((await process(f.viewers.coordinator, processBody({ version: 5 }))).status, 409);
      assert.equal((await process(f.viewers.coordinator, processBody({ academicTerm: "0".repeat(24) }))).status, 409);
      assert.equal((await schedule()).status, "READY_FOR_STUDENT_REVIEW");
    });

    // ---------------- Validation & permissions ----------------
    await test("Joi rejects malformed process requests (400)", async () => {
      for (const body of [{ version: 1 }, { academicTerm: String(f.term._id) }, processBody({ version: "1" }),
        processBody({ version: 0 }), processBody({ extra: true }), processBody({ academicTerm: "bad" })]) {
        assert.equal((await process(f.viewers.coordinator, body)).status, 400, JSON.stringify(body));
      }
      assert.equal((await call("post", "/api/advising-students/bad-id/schedule/process", f.viewers.coordinator, processBody())).status, 400);
      assert.equal((await call("post", "/api/advising-students/99-99999/schedule/process", f.viewers.coordinator, processBody())).status, 404);
    });

    await test("students, Administrators, removed Advisors and anonymous users cannot process or reopen", async () => {
      for (const viewer of [f.viewers.student1, f.viewers.admin]) {
        assert.equal((await process(viewer)).status, 403);
        assert.equal((await reopen(viewer, { ...processBody(), reason: "x" })).status, 403);
        assert.equal((await status(viewer)).status, 403);
      }
      assert.equal((await process(null)).status, 401);
      await Advisor.updateOne({ user: f.viewers.advisor.id }, { $set: { advisingSystemStatus: "REMOVED" } });
      assert.equal((await process(f.viewers.advisor)).status, 403);
      assert.equal((await schedule()).status, "READY_FOR_STUDENT_REVIEW");
    });

    // ---------------- Concurrency ----------------
    await test("processing racing with a slot-change submission never leaves a Pending request on a processed schedule", async () => {
      for (let round = 0; round < 4; round += 1) {
        f = await seed();
        const results = await Promise.allSettled([
          processAdvisingSchedule(f.viewers.coordinator, STUDENT, processBody()),
          createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f)),
        ]);
        const saved = await schedule();
        const pending = await SlotChangeRequest.countDocuments({ status: "PENDING" });
        assert.equal(results.filter((item) => item.status === "fulfilled").length, 1, JSON.stringify(results.map((r) => r.reason?.message)));
        assert.ok((saved.status === "PROCESSED" && pending === 0) || (saved.status === "READY_FOR_STUDENT_REVIEW" && pending === 1),
          `${saved.status} with ${pending} pending`);
      }
    });

    await test("two simultaneous process requests finalize once", async () => {
      f = await seed();
      const results = await Promise.allSettled([1, 2].map(() => processAdvisingSchedule(f.viewers.coordinator, STUDENT, processBody())));
      assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
      assert.equal((await schedule()).version, 2);
    });

    // ---------------- Requirement 82 ----------------
    await test("processing status offers reopen for a processed schedule", async () => {
      f = await seed();
      await process(f.viewers.coordinator);
      const st = await status();
      assert.equal(st.body.canReopen, true);
      assert.equal(st.body.canProcess, false);
      assert.equal(st.body.schedule.version, 2);
    });

    await test("a reason is required to reopen (400) and nothing changes", async () => {
      for (const reason of [undefined, "", "   ", "x".repeat(1001)]) {
        const res = await reopen(f.viewers.coordinator, { ...processBody({ version: 2 }), ...(reason === undefined ? {} : { reason }) });
        assert.equal(res.status, 400, String(reason));
      }
      assert.equal((await schedule()).status, "PROCESSED");
    });

    await test("Advisor reopens with a reason: Draft, reason saved, version bumped", async () => {
      const res = await reopen(f.viewers.advisor, { ...processBody({ version: 2 }), reason: "  Student failed a prerequisite in the makeup exam.  " });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const saved = await schedule();
      assert.equal(saved.status, "DRAFT");
      assert.equal(saved.reopenReason, "Student failed a prerequisite in the makeup exam.");
      assert.ok(saved.reopenedAt);
      assert.ok(saved.processedAt, "processing time is kept");
      assert.equal(saved.version, 3);
      assert.equal(String(saved.lastUpdatedBy), f.viewers.advisor.id);
      assert.equal(res.body.schedule.reopenReason, "Student failed a prerequisite in the makeup exam.");
      assert.equal(await Notification.countDocuments({ recipient: f.viewers.advisor.id, type: "ADVISEE_SCHEDULE_REOPENED",
        "relatedEntity.entityId": saved._id }), 0);
    });

    await test("the reopened schedule is hidden from the student, including download", async () => {
      assert.equal((await studentView()).status, 403);
      assert.equal((await call("get", "/api/schedules/me/current/pdf", f.viewers.student1)).status, 403);
      assert.equal((await call("post", "/api/slot-change-requests", f.viewers.student1, lectureRequestBody(f))).status, 403);
    });

    await test("staff still see the reopened Draft; it cannot be processed until reviewed again", async () => {
      const staffView = await call("get", `/api/schedules/${STUDENT}/current`, f.viewers.advisor);
      assert.equal(staffView.status, 200);
      assert.equal(staffView.body.status, "DRAFT");
      const st = await status();
      assert.equal(st.body.canProcess, false);
      assert.equal(st.body.canReopen, false);
      assert.equal(st.body.schedule.reopenReason, "Student failed a prerequisite in the makeup exam.");
      assert.equal((await process(f.viewers.coordinator, processBody({ version: 3 }))).status, 409);
    });

    await test("only a processed schedule can be reopened (409)", async () => {
      f = await seed();
      const res = await reopen(f.viewers.coordinator, { ...processBody(), reason: "Too early" });
      assert.equal(res.status, 409);
      assert.match(res.body.message, /Only a processed schedule/);
    });

    await test("reopen with a stale version is refused; simultaneous reopens apply once", async () => {
      f = await seed();
      await process(f.viewers.coordinator);
      assert.equal((await reopen(f.viewers.coordinator, { ...processBody({ version: 1 }), reason: "Stale" })).status, 409);
      const results = await Promise.all([1, 2].map(() =>
        reopen(f.viewers.coordinator, { ...processBody({ version: 2 }), reason: "Concurrent" })));
      assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
      assert.equal((await schedule()).version, 3);
    });

    await test("full cycle: process → reopen → review again → process again", async () => {
      // Requirement 80 (mark Ready for Student Review) is not implemented yet,
      // so the test returns the draft to review directly.
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status: "READY_FOR_STUDENT_REVIEW" } });
      assert.equal((await studentView()).status, 200, "visible again once ready for review");
      const { request: pending } = await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f));
      assert.equal((await process(f.viewers.coordinator, processBody({ version: 3 }))).status, 409);
      await decideSlotChangeRequest(f.viewers.advisor, pending.id, { decision: "REJECTED" });
      const res = await process(f.viewers.coordinator, processBody({ version: 3 }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const saved = await schedule();
      assert.equal(saved.status, "PROCESSED");
      assert.equal(saved.version, 4);
    });

    await test("regression (Req 50/6): the advising list shows the derived Processed status", async () => {
      const res = await call("get", "/api/advising-students?search=61-00001", f.viewers.coordinator);
      assert.equal(res.status, 200);
      const row = (res.body.students || res.body.rows || []).find((item) => item.studentId === STUDENT);
      assert.ok(row, JSON.stringify(res.body).slice(0, 300));
      assert.equal(row.workflow?.status || row.workflowStatus || row.status, "PROCESSED");
    });
  } finally {
    await stopDb();
    finish();
  }
})();
