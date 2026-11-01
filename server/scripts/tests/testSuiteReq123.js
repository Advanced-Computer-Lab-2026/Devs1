#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 123: Coordinators and Administrators view the automatically
// recorded history of schedule processing and reopening actions, for one
// selected advising student or for all advising students. Each entry shows the
// student ID, action, schedule version, staff full name, GUC email and role,
// date and time, and the reopening reason when applicable.
// Runs against an in-memory MongoDB replica set.
const assert = require("node:assert/strict");
const request = require("supertest");
const {
  startDb, stopDb, buildApp, bearer, seed, createRunner, lectureRequestBody, models,
} = require("./helpers/slotChangeTestDb");
const { createSlotChangeRequest } = require("../../src/services/slotChangeService");
const { processAdvisingSchedule } = require("../../src/services/advisingScheduleProcessingService");
const ScheduleActivity = require("../../src/models/ScheduleActivity");

const { Schedule, User } = models;
const HISTORY = "/api/coordinator/schedule-history";
const studentHistory = (studentId) => `/api/coordinator/students/${studentId}/schedule-history`;

(async () => {
  console.log("=== REQUIREMENT 123: SCHEDULE PROCESSING AND REOPENING HISTORY ===\n");
  const { test, finish } = createRunner("Requirement 123");
  await startDb();
  const app = buildApp();
  let f;
  const call = (method, path, viewer, body) => {
    const req = request(app)[method](path);
    if (viewer) req.set("Authorization", bearer(viewer));
    return body ? req.send(body) : req;
  };
  const termBody = (version, extra = {}) => ({ academicTerm: String(f.term._id), version, ...extra });
  const processAs = (viewer, studentId, version) =>
    call("post", `/api/advising-students/${studentId}/schedule/process`, viewer, termBody(version));
  const reopenAs = (viewer, studentId, version, reason) =>
    call("post", `/api/advising-students/${studentId}/schedule/reopen`, viewer, termBody(version, reason === undefined ? {} : { reason }));
  const entries = () => ScheduleActivity.find().sort({ occurredAt: 1, _id: 1 }).lean();

  try {
    // ---------------- Automatic recording ----------------
    await test("processing records a PROCESSED entry automatically", async () => {
      f = await seed();
      assert.equal((await processAs(f.viewers.coordinator, "61-00001", 1)).status, 200);
      const [entry, ...rest] = await entries();
      assert.equal(rest.length, 0);
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(entry.action, "PROCESSED");
      assert.equal(String(entry.student), String(f.students.s1._id));
      assert.equal(String(entry.schedule), String(f.schedules.sch1._id));
      assert.equal(entry.scheduleVersion, schedule.version);
      assert.equal(entry.scheduleVersion, 2);
      assert.deepEqual({ ...entry.staff, user: String(entry.staff.user) },
        { user: f.viewers.coordinator.id, fullName: "Main Coordinator", email: "coordinator6@guc.edu.eg", role: "COORDINATOR" });
      assert.equal(entry.occurredAt.getTime(), schedule.processedAt.getTime());
      assert.equal(entry.reopeningReason, undefined);
    });

    await test("reopening records a REOPENED entry with the reason", async () => {
      assert.equal((await reopenAs(f.viewers.advisor, "61-00001", 2, "  Prerequisite failed in makeup.  ")).status, 200);
      const all = await entries();
      assert.equal(all.length, 2);
      const entry = all[1];
      const schedule = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(entry.action, "REOPENED");
      assert.equal(entry.scheduleVersion, 3);
      assert.equal(entry.reopeningReason, "Prerequisite failed in makeup.");
      assert.equal(entry.staff.fullName, "Assigned Advisor");
      assert.equal(entry.staff.email, "advisor4@guc.edu.eg");
      assert.equal(entry.staff.role, "ADVISOR");
      assert.equal(entry.occurredAt.getTime(), schedule.reopenedAt.getTime());
    });

    await test("refused actions record nothing", async () => {
      assert.equal((await reopenAs(f.viewers.coordinator, "61-00001", 3, "Not processed")).status, 409);
      assert.equal((await reopenAs(f.viewers.coordinator, "61-00002", 1)).status, 400, "missing reason");
      assert.equal((await processAs(f.viewers.coordinator, "61-00001", 3)).status, 409, "draft");
      assert.equal((await processAs(f.viewers.coordinator, "61-00002", 7)).status, 409, "stale version");
      await createSlotChangeRequest(f.viewers.student2, lectureRequestBody(f));
      assert.equal((await processAs(f.viewers.coordinator, "61-00002", 1)).status, 409, "blocked by a pending request");
      assert.equal((await entries()).length, 2);
    });

    await test("the entry and the schedule change are saved together or not at all", async () => {
      f = await seed();
      const original = ScheduleActivity.create;
      ScheduleActivity.create = async () => { throw new Error("history store unavailable"); };
      try {
        assert.equal((await processAs(f.viewers.coordinator, "61-00001", 1)).status, 500);
        assert.equal((await Schedule.findById(f.schedules.sch1._id).lean()).status, "READY_FOR_STUDENT_REVIEW");
        ScheduleActivity.create = original;
        assert.equal((await processAs(f.viewers.coordinator, "61-00001", 1)).status, 200);
        ScheduleActivity.create = async () => { throw new Error("history store unavailable"); };
        assert.equal((await reopenAs(f.viewers.coordinator, "61-00001", 2, "Reason")).status, 500);
        assert.equal((await Schedule.findById(f.schedules.sch1._id).lean()).status, "PROCESSED");
      } finally {
        ScheduleActivity.create = original;
      }
      assert.deepEqual((await entries()).map((entry) => entry.action), ["PROCESSED"]);
    });

    await test("simultaneous process requests record exactly one entry", async () => {
      f = await seed();
      await Promise.allSettled([1, 2, 3].map(() =>
        processAdvisingSchedule(f.viewers.coordinator, "61-00001", termBody(1))));
      assert.equal((await entries()).length, 1);
    });

    // ---------------- Viewing the history ----------------
    await test("global history lists every advising student's entries, newest first, with all fields", async () => {
      f = await seed();
      await processAs(f.viewers.coordinator, "61-00001", 1);
      await processAs(f.viewers.advisor, "61-00002", 1);
      await reopenAs(f.viewers.coordinator, "61-00001", 2, "Course added after makeup");
      for (const viewer of [f.viewers.coordinator, f.viewers.admin]) {
        const res = await call("get", HISTORY, viewer);
        assert.equal(res.status, 200);
        assert.equal(res.body.count, 3);
        assert.deepEqual(res.body.entries.map((entry) => `${entry.studentId} ${entry.action} v${entry.scheduleVersion}`),
          ["61-00001 REOPENED v3", "61-00002 PROCESSED v2", "61-00001 PROCESSED v2"]);
      }
      const [reopened, processed] = (await call("get", HISTORY, f.viewers.admin)).body.entries;
      assert.deepEqual(Object.keys(reopened).sort(),
        ["academicTerm", "action", "id", "occurredAt", "reopeningReason", "scheduleVersion", "staff", "studentId", "studentName"]);
      assert.equal(reopened.studentName, "Advising One");
      assert.deepEqual(reopened.staff, { fullName: "Main Coordinator", email: "coordinator6@guc.edu.eg", role: "COORDINATOR" });
      assert.equal(reopened.reopeningReason, "Course added after makeup");
      assert.equal(reopened.academicTerm, "Winter 2026/2027");
      assert.ok(!Number.isNaN(new Date(reopened.occurredAt).getTime()));
      assert.equal(processed.reopeningReason, null, "no reason for a processing entry");
      assert.deepEqual(processed.staff, { fullName: "Assigned Advisor", email: "advisor4@guc.edu.eg", role: "ADVISOR" });
    });

    await test("a selected student's history shows only that student's entries", async () => {
      const res = await call("get", studentHistory("61-00001"), f.viewers.coordinator);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.student, { studentId: "61-00001", fullName: "Advising One" });
      assert.deepEqual(res.body.entries.map((entry) => entry.action), ["REOPENED", "PROCESSED"]);
      assert.ok(res.body.entries.every((entry) => entry.studentId === "61-00001"));
      const other = await call("get", studentHistory("61-00002"), f.viewers.admin);
      assert.deepEqual(other.body.entries.map((entry) => entry.action), ["PROCESSED"]);
    });

    await test("a student with no recorded actions has an empty history", async () => {
      f = await seed();
      const res = await call("get", studentHistory("61-00001"), f.viewers.coordinator);
      assert.equal(res.status, 200);
      assert.equal(res.body.count, 0);
      assert.deepEqual(res.body.entries, []);
      assert.deepEqual((await call("get", HISTORY, f.viewers.coordinator)).body, { count: 0, entries: [] });
    });

    await test("the recorded staff details do not change if the staff member is renamed later", async () => {
      await processAs(f.viewers.coordinator, "61-00001", 1);
      await User.updateOne({ _id: f.viewers.coordinator.id }, { $set: { fullName: "Renamed Coordinator" } });
      const [entry] = (await call("get", HISTORY, f.viewers.coordinator)).body.entries;
      assert.equal(entry.staff.fullName, "Main Coordinator");
    });

    await test("full cycle: process, reopen, review again, process again gives three versioned entries", async () => {
      await reopenAs(f.viewers.coordinator, "61-00001", 2, "Second thoughts");
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status: "READY_FOR_STUDENT_REVIEW" } });
      assert.equal((await processAs(f.viewers.advisor, "61-00001", 3)).status, 200);
      const res = await call("get", studentHistory("61-00001"), f.viewers.coordinator);
      assert.deepEqual(res.body.entries.map((entry) => `${entry.action} v${entry.scheduleVersion}`),
        ["PROCESSED v4", "REOPENED v3", "PROCESSED v2"]);
    });

    // ---------------- Access and validation ----------------
    await test("only Coordinators and Administrators can view the history", async () => {
      for (const viewer of [f.viewers.advisor, f.viewers.student1]) {
        assert.equal((await call("get", HISTORY, viewer)).status, 403);
        assert.equal((await call("get", studentHistory("61-00001"), viewer)).status, 403);
      }
      assert.equal((await call("get", HISTORY, null)).status, 401);
    });

    await test("invalid requests are rejected", async () => {
      assert.equal((await call("get", `${HISTORY}?action=PROCESSED`, f.viewers.coordinator)).status, 400);
      assert.equal((await call("get", studentHistory("bad-id"), f.viewers.coordinator)).status, 400);
      assert.equal((await call("get", studentHistory("99-99999"), f.viewers.coordinator)).status, 404);
      assert.equal((await call("get", studentHistory("61-00003"), f.viewers.coordinator)).status, 404, "normal student");
    });

    await test("the history is read-only: entries cannot be created, changed or deleted through the API", async () => {
      const before = await entries();
      for (const method of ["post", "put", "patch", "delete"]) {
        assert.equal((await call(method, HISTORY, f.viewers.coordinator, { action: "PROCESSED" })).status, 404, method);
        assert.equal((await call(method, studentHistory("61-00001"), f.viewers.coordinator, {})).status, 404, method);
      }
      assert.deepEqual(await entries(), before);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
