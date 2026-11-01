#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 121: backfilling delivery keys onto reminders created before keys
// existed. Old reminders are produced as the old job produced them (same type,
// title, message and links, no key). Runs against an in-memory MongoDB.
const assert = require("node:assert/strict");
const {
  startDb, stopDb, seed, createRunner, models, DAY,
} = require("./helpers/slotChangeTestDb");
const { sendDueDeadlineReminders, REMINDER_TYPES } = require("../../src/services/advisingDeadlineReminderService");
const { backfillReminderDedupeKeys } = require("../migrations/backfillReminderDedupeKeys");
const Notification = require("../../src/models/Notification");

const { AcademicTerm, Schedule } = models;

(async () => {
  console.log("=== REQUIREMENT 121: BACKFILL DELIVERY KEYS ON OLD REMINDERS ===\n");
  const { test, finish } = createRunner("Requirement 121 backfill");
  await startDb();
  let f;
  const all = () => Notification.find().select("+dedupeKey").sort({ createdAt: 1, _id: 1 }).lean();
  const reminders = () => Notification.find({ type: { $in: REMINDER_TYPES } }).select("+dedupeKey").lean();
  // Reminders exactly as the old job left them: everything except the key.
  const oldReminders = async (deadlineOffsetDays = 2) => {
    f = await seed({ deadlineOffsetDays });
    await sendDueDeadlineReminders();
    await Notification.collection.updateMany({}, { $unset: { dedupeKey: "" } });
    return all();
  };

  try {
    await test("baseline: without a backfill, deploying the new job re-sends the round once", async () => {
      await oldReminders();
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 2, coordinator: 1 });
      assert.equal((await reminders()).length, 6, "each recipient would get the same round twice");
    });

    await test("dry run reports the matches and writes nothing", async () => {
      const before = await oldReminders();
      const report = await backfillReminderDedupeKeys();
      assert.equal(report.apply, false);
      assert.equal(report.examined, 3);
      assert.equal(report.matched, 3);
      assert.equal(report.updated, 0);
      assert.deepEqual(report.unchanged, []);
      assert.deepEqual(await all(), before, "no record changed");
    });

    await test("apply sets exactly the keys the job would use, changing nothing else", async () => {
      const before = await all();
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.updated, 3);
      const after = await all();
      assert.equal(after.length, before.length, "nothing deleted or added");
      after.forEach((item, index) => {
        const { dedupeKey, ...rest } = item;
        assert.ok(dedupeKey);
        assert.deepEqual(rest, before[index], "only the key was added; updatedAt untouched");
      });
      // The keys must be the ones the job computes: a run now sends nothing new.
      assert.deepEqual(await sendDueDeadlineReminders(), { terms: 1, advisor: 0, coordinator: 0 });
      assert.equal((await reminders()).length, 3);
    });

    await test("running the backfill again changes nothing", async () => {
      const before = await all();
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.examined, 0);
      assert.deepEqual(await all(), before);
    });

    await test("the later 1-day round is still sent once after a backfill", async () => {
      const deadline = (await AcademicTerm.findById(f.term._id).lean()).advisingDeadline;
      assert.deepEqual(await sendDueDeadlineReminders(new Date(deadline.getTime() - 0.5 * DAY)), { terms: 1, advisor: 2, coordinator: 1 });
      assert.deepEqual(await sendDueDeadlineReminders(new Date(deadline.getTime() - 0.4 * DAY)), { terms: 1, advisor: 0, coordinator: 0 });
    });

    await test("reminders sent before the deadline was moved are left unchanged", async () => {
      await oldReminders();
      await AcademicTerm.updateOne({ _id: f.term._id }, { $set: { advisingDeadline: new Date(Date.now() + 2.5 * DAY) } });
      const before = await all();
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.updated, 0);
      assert.equal(report.unchanged.length, 3);
      assert.ok(report.unchanged.every((item) => /deadline was moved/.test(item.reason)));
      assert.deepEqual(await all(), before);
    });

    await test("duplicate old copies: only the earliest is keyed, the rest are kept as they are", async () => {
      const [first] = await oldReminders();
      const { _id, ...copy } = first;
      await Notification.collection.insertOne({ ...copy, createdAt: new Date(first.createdAt.getTime() + 1000) });
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.updated, 3);
      assert.equal(report.unchanged.length, 1);
      assert.match(report.unchanged[0].reason, /earlier copy/);
      const keyed = (await all()).filter((item) => item.dedupeKey);
      assert.equal(keyed.length, 3);
      assert.ok(keyed.some((item) => String(item._id) === String(first._id)), "the earliest copy holds the key");
      assert.equal((await all()).length, 4, "nothing deleted");
    });

    await test("reminders whose schedule no longer exists, or created outside the round window, are left unchanged", async () => {
      const old = await oldReminders();
      const advisorReminders = old.filter((item) => item.relatedEntity.entityType === "Schedule");
      await Schedule.deleteOne({ _id: advisorReminders[0].relatedEntity.entityId });
      await Notification.collection.updateOne({ _id: advisorReminders[1]._id }, { $set: { createdAt: new Date(Date.now() - 5 * DAY) } });
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.updated, 1, "only the Coordinator summary");
      const reasons = report.unchanged.map((item) => item.reason).sort();
      assert.match(reasons[0], /not created inside this round's window/);
      assert.match(reasons[1], /no longer exists/);
    });

    await test("an old copy whose round was already re-sent with a key is left unchanged", async () => {
      await oldReminders();
      await sendDueDeadlineReminders();
      const before = await all();
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.updated, 0);
      assert.equal(report.unchanged.length, 3);
      assert.ok(report.unchanged.every((item) => /already exists/.test(item.reason)));
      assert.deepEqual(await all(), before);
    });

    await test("unrelated notifications are never touched", async () => {
      await oldReminders();
      await Notification.create({ recipient: f.viewers.coordinator.id, type: "SLOT_CHANGE_SUBMITTED", title: "Other",
        message: "Winter 2026/2027 advising deadline on anything", channels: ["IN_APP"] });
      const report = await backfillReminderDedupeKeys({ apply: true });
      assert.equal(report.examined, 3);
      const other = await Notification.findOne({ type: "SLOT_CHANGE_SUBMITTED" }).select("+dedupeKey").lean();
      assert.equal(other.dedupeKey, undefined);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
