/* eslint-disable no-console */
// Requirement 121: give advising-deadline reminders created before delivery
// keys existed the key the current reminder job would use, so the job does not
// send a second copy of a round that was already delivered.
//
// A reminder is backfilled only when it can be matched safely:
//   1. it is a reminder (known type, linked to a Schedule or AcademicTerm, with a recipient);
//   2. its schedule and term still exist;
//   3. its message names the term's CURRENT advising deadline (so the deadline
//      has not been moved since it was sent);
//   4. it was created inside that round's window for that deadline;
//   5. no other notification already holds the same key (only the earliest of
//      several old copies is keyed).
// Anything else is reported and left unchanged. Nothing is deleted, and only
// the dedupeKey field is ever set (updatedAt is not touched).
//
// Usage (from the server folder):
//   node scripts/migrations/backfillReminderDedupeKeys.js           dry run: reports only, writes nothing
//   node scripts/migrations/backfillReminderDedupeKeys.js --apply   sets the matched keys
const mongoose = require("mongoose");
const Notification = require("../../src/models/Notification");
const Schedule = require("../../src/models/Schedule");
const AcademicTerm = require("../../src/models/AcademicTerm");
const {
  REMINDER_WINDOWS, DAY, deliveryKey, formatDeadline, termLabel,
} = require("../../src/services/advisingDeadlineReminderService");

const WINDOW_BY_TYPE = new Map(REMINDER_WINDOWS.map((window) => [window.type, window]));
const ENTITY_TYPES = ["Schedule", "AcademicTerm"];

const backfillReminderDedupeKeys = async ({ apply = false } = {}) => {
  const candidates = await Notification.find({
    type: { $in: [...WINDOW_BY_TYPE.keys()] },
    dedupeKey: { $exists: false },
  }).sort({ createdAt: 1, _id: 1 }).lean();

  const report = { apply, examined: candidates.length, matched: 0, updated: 0, unchanged: [], plan: [] };
  const skip = (notification, reason) => report.unchanged.push({ id: String(notification._id), type: notification.type, reason });

  const scheduleIds = candidates.filter((item) => item.relatedEntity?.entityType === "Schedule").map((item) => item.relatedEntity.entityId);
  const schedules = new Map((await Schedule.find({ _id: { $in: scheduleIds } }).select("academicTerm").lean())
    .map((schedule) => [String(schedule._id), schedule]));
  const termIds = [
    ...[...schedules.values()].map((schedule) => schedule.academicTerm),
    ...candidates.filter((item) => item.relatedEntity?.entityType === "AcademicTerm").map((item) => item.relatedEntity.entityId),
  ];
  const terms = new Map((await AcademicTerm.find({ _id: { $in: termIds } }).lean()).map((term) => [String(term._id), term]));

  const claimed = new Set();
  for (const notification of candidates) {
    const window = WINDOW_BY_TYPE.get(notification.type);
    const { entityType, entityId } = notification.relatedEntity || {};
    if (!ENTITY_TYPES.includes(entityType) || !entityId || !notification.recipient) {
      skip(notification, "Not linked to a schedule or term and a recipient.");
      continue;
    }
    const term = entityType === "AcademicTerm"
      ? terms.get(String(entityId))
      : terms.get(String(schedules.get(String(entityId))?.academicTerm));
    if (!term) {
      skip(notification, `Its ${entityType === "Schedule" ? "schedule or term" : "term"} no longer exists.`);
      continue;
    }
    const deadline = new Date(term.advisingDeadline);
    if (!String(notification.message).includes(`${termLabel(term)} advising deadline on ${formatDeadline(deadline)}`)) {
      skip(notification, "Its message names a different deadline than the term's current one (the deadline was moved).");
      continue;
    }
    const created = new Date(notification.createdAt).getTime();
    if (!(created >= deadline.getTime() - window.daysBefore * DAY && created < deadline.getTime())) {
      skip(notification, "It was not created inside this round's window for the current deadline.");
      continue;
    }
    const key = deliveryKey({ window, entityType, entityId, deadline, recipient: notification.recipient });
    if (claimed.has(key)) {
      skip(notification, "An earlier copy of the same round is being keyed; this duplicate is left as it is.");
      continue;
    }
    if (await Notification.exists({ dedupeKey: key })) {
      skip(notification, "A notification with this key already exists (the round was already re-sent with a key).");
      continue;
    }
    claimed.add(key);
    report.matched += 1;
    report.plan.push({ id: String(notification._id), dedupeKey: key });
  }

  if (apply && report.plan.length) {
    await Notification.createIndexes();
    for (const item of report.plan) {
      try {
        const result = await Notification.updateOne(
          { _id: item.id, dedupeKey: { $exists: false } },
          { $set: { dedupeKey: item.dedupeKey } },
          { timestamps: false }
        );
        report.updated += result.modifiedCount;
      } catch (error) {
        if (error.code !== 11000) throw error;
        report.unchanged.push({ id: item.id, reason: "The key was taken by another notification while backfilling." });
      }
    }
  }
  return report;
};

if (require.main === module) {
  require("dotenv").config();
  (async () => {
    // autoIndex off: a dry run must not build indexes either. --apply creates
    // the unique index itself just before writing.
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false });
    const report = await backfillReminderDedupeKeys({ apply: process.argv.includes("--apply") });
    console.log(JSON.stringify({
      mode: report.apply ? "apply" : "dry run (nothing written)",
      examined: report.examined,
      matched: report.matched,
      updated: report.updated,
      unchanged: report.unchanged,
    }, null, 2));
    await mongoose.disconnect();
  })().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { backfillReminderDedupeKeys };
