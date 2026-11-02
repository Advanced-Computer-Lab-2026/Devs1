#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 121: Advisors and Coordinators receive in-app reminders before the
// advising deadline for advising schedules that remain open. Agreed rules:
// rounds 3 days and 1 day before the deadline, each sent once; Advisors get one
// reminder per open schedule of an actively assigned student; Coordinators get
// one summary of every open schedule; students without a schedule are excluded.
// Runs against an in-memory MongoDB replica set.
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");
const request = require("supertest");
const {
  startDb, stopDb, getDbUri, reconnectDb, buildApp, bearer, seed, createRunner, models, DAY,
} = require("./helpers/slotChangeTestDb");
const {
  sendDueDeadlineReminders, startDeadlineReminderJob, REMINDER_TYPES,
} = require("../../src/services/advisingDeadlineReminderService");
const Notification = require("../../src/models/Notification");

const { Schedule, Advisor, AdvisorAssignment, Student, User, AcademicTerm } = models;
const THREE = "ADVISING_DEADLINE_REMINDER_3_DAYS";
const ONE = "ADVISING_DEADLINE_REMINDER_1_DAY";

(async () => {
  console.log("=== REQUIREMENT 121: ADVISING DEADLINE REMINDERS ===\n");
  const { test, finish } = createRunner("Requirement 121");
  await startDb();
  const app = buildApp();
  let f;
  const reminders = (filter = {}) => Notification.find({ type: { $in: REMINDER_TYPES }, ...filter }).lean();
  const forUser = (viewer, type) => reminders({ recipient: viewer.id, ...(type ? { type } : {}) });

  try {
    await test("3 days before: the assigned Advisor gets one reminder per open schedule", async () => {
      f = await seed({ deadlineOffsetDays: 2.5 });
      const totals = await sendDueDeadlineReminders();
      assert.deepEqual(totals, { terms: 1, advisor: 2, coordinator: 1 });
      const mine = await forUser(f.viewers.advisor, THREE);
      assert.equal(mine.length, 2);
      assert.deepEqual(mine.map((item) => String(item.relatedEntity.entityId)).sort(),
        [String(f.schedules.sch1._id), String(f.schedules.sch2._id)].sort());
      const first = mine.find((item) => String(item.relatedEntity.entityId) === String(f.schedules.sch1._id));
      assert.equal(first.title, "Advising deadline in 3 days");
      assert.match(first.message, /Advising One \(61-00001\)/);
      assert.match(first.message, /Ready for student review/);
      assert.match(first.message, /Winter 2026\/2027 advising deadline/);
      assert.deepEqual(first.channels, ["IN_APP"]);
      assert.equal(first.isRead, false);
      assert.equal(first.relatedEntity.entityType, "Schedule");
    });

    await test("the Coordinator gets one summary listing every open schedule", async () => {
      const [summary] = await forUser(f.viewers.coordinator);
      assert.equal((await forUser(f.viewers.coordinator)).length, 1);
      assert.equal(summary.type, THREE);
      assert.equal(summary.title, "Advising deadline in 3 days: 2 open schedules");
      assert.match(summary.message, /Advising One \(61-00001\).*Advising Two \(61-00002\)/);
      assert.equal(summary.relatedEntity.entityType, "AcademicTerm");
      assert.equal(String(summary.relatedEntity.entityId), String(f.term._id));
    });

    await test("unassigned Advisors, Administrators and students get nothing", async () => {
      for (const viewer of [f.viewers.otherAdvisor, f.viewers.admin, f.viewers.student1, f.viewers.student2, f.viewers.normal]) {
        assert.equal((await forUser(viewer)).length, 0);
      }
    });

    await test("running again (or every hour) never duplicates a reminder", async () => {
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 0, coordinator: 0 });
      await Promise.all([1, 2, 3].map(() => sendDueDeadlineReminders()));
      assert.equal((await reminders()).length, 3);
    });

    await test("1 day before: a second round is sent once, keeping the first", async () => {
      await AcademicTerm.updateOne({ _id: f.term._id }, { $set: { advisingDeadline: new Date(Date.now() + 0.5 * DAY) } });
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 2, coordinator: 1 });
      assert.equal((await forUser(f.viewers.advisor, ONE)).length, 2);
      assert.equal((await forUser(f.viewers.advisor, THREE)).length, 2);
      assert.equal((await forUser(f.viewers.coordinator, ONE))[0].title, "Advising deadline in 1 day: 2 open schedules");
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 0, coordinator: 0 });
    });

    await test("a missed 3-day round is not sent late: inside the last day only the 1-day reminder goes out", async () => {
      f = await seed({ deadlineOffsetDays: 0.5 });
      await sendDueDeadlineReminders();
      assert.equal((await reminders({ type: THREE })).length, 0);
      assert.equal((await reminders({ type: ONE })).length, 3);
    });

    for (const [label, offset] of [["more than 3 days before", 3.5], ["after the deadline", -0.1]]) {
      await test(`nothing is sent ${label}`, async () => {
        f = await seed({ deadlineOffsetDays: offset });
        assert.deepEqual(await sendDueDeadlineReminders(), { terms: 0, advisor: 0, coordinator: 0 });
        assert.equal((await reminders()).length, 0);
      });
    }

    await test("processed schedules are not reminded; a fully processed term sends nothing", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      await Schedule.updateOne({ _id: f.schedules.sch2._id }, { $set: { status: "PROCESSED" } });
      await sendDueDeadlineReminders();
      assert.deepEqual((await forUser(f.viewers.advisor)).map((item) => String(item.relatedEntity.entityId)), [String(f.schedules.sch1._id)]);
      assert.match((await forUser(f.viewers.coordinator))[0].title, /1 open schedule$/);
      f = await seed({ deadlineOffsetDays: 2, scheduleStatus: "PROCESSED" });
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 0, coordinator: 0 });
    });

    await test("drafts and reopened drafts are open; students with no schedule are excluded", async () => {
      f = await seed({ deadlineOffsetDays: 2, scheduleStatus: "DRAFT" });
      await Schedule.deleteOne({ _id: f.schedules.sch2._id });
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { reopenedAt: new Date(), reopenReason: "Test" } });
      await sendDueDeadlineReminders();
      const mine = await forUser(f.viewers.advisor);
      assert.equal(mine.length, 1);
      assert.match(mine[0].message, /Advising One \(61-00001\) · Draft/);
      const [summary] = await forUser(f.viewers.coordinator);
      assert.doesNotMatch(summary.message, /61-00002/);
    });

    await test("ended assignments, removed Advisors and inactive accounts receive nothing", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      await AdvisorAssignment.updateOne({ student: f.students.s2._id }, { $set: { status: "ENDED" } });
      await sendDueDeadlineReminders();
      assert.equal((await forUser(f.viewers.advisor)).length, 1, "only the still-assigned student");
      assert.match((await forUser(f.viewers.coordinator))[0].message, /61-00002/, "Coordinator still sees the unassigned student");

      f = await seed({ deadlineOffsetDays: 2 });
      await Advisor.updateOne({ user: f.viewers.advisor.id }, { $set: { advisingSystemStatus: "REMOVED" } });
      await User.updateOne({ _id: f.viewers.coordinator.id }, { $set: { accountStatus: "INACTIVE" } });
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 0, coordinator: 0 });
    });

    await test("inactive students' schedules are not included", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      await Student.updateOne({ _id: f.students.s2._id }, { $set: { enrollmentStatus: "INACTIVE" } });
      await sendDueDeadlineReminders();
      assert.equal((await forUser(f.viewers.advisor)).length, 1);
      assert.match((await forUser(f.viewers.coordinator))[0].title, /1 open schedule$/);
    });

    await test("each term with an approaching deadline is reminded separately; other terms are ignored", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      const now = Date.now();
      await AcademicTerm.create({
        academicYear: "2026/2027", season: "SPRING",
        termStartDate: new Date(now + 100 * DAY), termEndDate: new Date(now + 200 * DAY),
        teachingStartDate: new Date(now + 101 * DAY), teachingEndDate: new Date(now + 190 * DAY),
        registrationStartDate: new Date(now + 50 * DAY), registrationEndDate: new Date(now + 60 * DAY),
        advisingDeadline: new Date(now + 99 * DAY), wholeScheduleSwapDeadline: new Date(now + 120 * DAY),
      });
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 2, coordinator: 1 });
    });

    await test("regression (Req 5): reminders appear in the recipient's notifications and can be marked read", async () => {
      const list = await request(app).get("/api/notifications").set("Authorization", bearer(f.viewers.advisor));
      assert.equal(list.status, 200);
      assert.equal(list.body.notifications.length, 2);
      const id = list.body.notifications[0]._id;
      const read = await request(app).patch(`/api/notifications/${id}/read`).set("Authorization", bearer(f.viewers.advisor));
      assert.equal(read.status, 200);
      assert.equal((await Notification.findById(id).lean()).isRead, true);
      const other = await request(app).patch(`/api/notifications/${id}/read`).set("Authorization", bearer(f.viewers.otherAdvisor));
      assert.equal(other.status, 404, "another user cannot mark it");
      const coordinatorList = await request(app).get("/api/notifications").set("Authorization", bearer(f.viewers.coordinator));
      assert.equal(coordinatorList.body.notifications.length, 1);
    });

    // ---------------- Database-backed once-only guarantee ----------------
    await test("the database enforces one copy per delivery key; the key is not exposed", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      await sendDueDeadlineReminders();
      const index = (await Notification.collection.indexes()).find((item) => item.key.dedupeKey === 1);
      assert.ok(index, "unique delivery index exists");
      assert.equal(index.unique, true);
      assert.deepEqual(index.partialFilterExpression, { dedupeKey: { $exists: true } });
      const sent = await Notification.findOne({ type: THREE, recipient: f.viewers.coordinator.id }).select("+dedupeKey").lean();
      assert.match(sent.dedupeKey, new RegExp(`^${THREE}\\|AcademicTerm:${f.term._id}\\|deadline:.+\\|recipient:${f.viewers.coordinator.id}$`));
      const { _id, createdAt, updatedAt, ...copy } = sent;
      await assert.rejects(() => Notification.create(copy), (error) => error.code === 11000);
      await assert.rejects(() => Notification.collection.insertOne({ ...copy }), (error) => error.code === 11000,
        "even a raw insert that bypasses Mongoose is rejected");
      assert.equal((await Notification.findById(sent._id).lean()).dedupeKey, undefined, "hidden by default");
      const list = await request(app).get("/api/notifications").set("Authorization", bearer(f.viewers.coordinator));
      assert.equal(list.body.notifications[0].dedupeKey, undefined, "not exposed by the notifications API");
      await Notification.create({ recipient: f.viewers.coordinator.id, type: "OTHER", title: "Unrelated", message: "x", channels: ["IN_APP"] });
      await Notification.create({ recipient: f.viewers.coordinator.id, type: "OTHER", title: "Unrelated", message: "y", channels: ["IN_APP"] });
      assert.equal(await Notification.countDocuments({ type: "OTHER" }), 2, "notifications without a key are unaffected");
    });

    await test("after a server restart the same round is not sent again, and the next round is sent once", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      const quiet = { log() {}, error() {} };
      const first = startDeadlineReminderJob({ logger: quiet });
      assert.deepEqual(await first.firstRun, { terms: 1, advisor: 2, coordinator: 1 });
      first.stop();

      await reconnectDb(); // a restarted server: new connection, no memory of the previous run
      const restarted = startDeadlineReminderJob({ logger: quiet });
      assert.deepEqual(await restarted.firstRun, { terms: 1, advisor: 0, coordinator: 0 });
      restarted.stop();
      assert.equal((await reminders()).length, 3);

      // Later, inside the final day, the 1-day round is sent once, again across a restart.
      const deadline = (await AcademicTerm.findById(f.term._id).lean()).advisingDeadline;
      const lastDay = new Date(deadline.getTime() - 0.5 * DAY);
      assert.deepEqual(await sendDueDeadlineReminders(lastDay), { terms: 1, advisor: 2, coordinator: 1 });
      await reconnectDb();
      assert.deepEqual(await sendDueDeadlineReminders(lastDay), { terms: 1, advisor: 0, coordinator: 0 });
      assert.equal((await reminders({ type: ONE })).length, 3);
      assert.equal((await reminders({ type: THREE })).length, 3);
    });

    await test("four separate server processes running at the same moment send each reminder once", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      const startAt = Date.now() + 3000;
      const script = path.join(__dirname, "helpers", "reminderInstance.js");
      const runInstance = () => new Promise((resolve, reject) => {
        execFile(process.execPath, [script, getDbUri(), String(startAt)], { timeout: 60000 }, (error, stdout, stderr) => {
          if (error) reject(new Error(stderr || error.message));
          else resolve(JSON.parse(stdout.trim().split("\n").pop()));
        });
      });
      const totals = await Promise.all([1, 2, 3, 4].map(runInstance));
      assert.equal(totals.reduce((sum, item) => sum + item.advisor, 0), 2, JSON.stringify(totals));
      assert.equal(totals.reduce((sum, item) => sum + item.coordinator, 0), 1, JSON.stringify(totals));
      assert.equal((await reminders()).length, 3);
      assert.equal((await forUser(f.viewers.advisor)).length, 2);
      assert.equal((await forUser(f.viewers.coordinator)).length, 1);
    });

    await test("many simultaneous runs in one process, bypassing the job's overlap check, send each reminder once", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      const totals = await Promise.all(Array.from({ length: 10 }, () => sendDueDeadlineReminders()));
      assert.equal(totals.reduce((sum, item) => sum + item.advisor + item.coordinator, 0), 3);
      assert.equal((await reminders()).length, 3);
    });

    await test("a moved deadline gets its own rounds, each still sent only once", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      await sendDueDeadlineReminders();
      await AcademicTerm.updateOne({ _id: f.term._id }, { $set: { advisingDeadline: new Date(Date.now() + 2.5 * DAY) } });
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 2, coordinator: 1 });
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 0, coordinator: 0 });
      assert.equal((await reminders({ type: THREE })).length, 6);
    });

    await test("if the unique index cannot be ensured, nothing is sent", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      const original = Notification.createIndexes;
      Notification.createIndexes = async () => { throw new Error("index build failed"); };
      try {
        await assert.rejects(() => sendDueDeadlineReminders(), /index build failed/);
      } finally {
        Notification.createIndexes = original;
      }
      assert.equal((await reminders()).length, 0);
    });

    await test("the hourly job runs at start-up, never overlaps, logs failures and can be stopped", async () => {
      f = await seed({ deadlineOffsetDays: 2 });
      const logs = [];
      const logger = { log: (line) => logs.push(line), error: (...args) => logs.push(`ERROR ${args.join(" ")}`) };
      const job = startDeadlineReminderJob({ intervalMs: 60 * 60 * 1000, logger });
      const [first, overlapping] = await Promise.all([job.firstRun, job.runNow()]);
      job.stop();
      assert.deepEqual(first, { terms: 1, advisor: 2, coordinator: 1 });
      assert.equal(overlapping, null, "a run already in progress is not repeated");
      assert.equal((await reminders()).length, 3);
      assert.match(logs.join("\n"), /2 Advisor, 1 Coordinator/);

      const failing = startDeadlineReminderJob({ intervalMs: 60 * 60 * 1000, logger });
      failing.stop();
      await failing.firstRun;
      const original = AcademicTerm.find;
      AcademicTerm.find = () => { throw new Error("database unavailable"); };
      try {
        assert.equal(await failing.runNow(), null);
      } finally {
        AcademicTerm.find = original;
      }
      assert.match(logs.join("\n"), /ERROR Advising deadline reminders failed: database unavailable/);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
