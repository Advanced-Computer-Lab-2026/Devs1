const mongoose = require("mongoose");
const { createHash } = require("node:crypto");
const Notification = require("../models/Notification");
const Cursor = require("../models/AdminNotificationCursor");
const User = require("../models/User");

// Projected fields are deliberately limited to admin-visible information.
// Passwords, OAuth tokens, reset codes and delivery locks never enter messages.
const definitions = [
  ["AcademicTerm", "Academic term", "academicYear season termStartDate termEndDate teachingStartDate teachingEndDate registrationStartDate registrationEndDate advisingStartDate advisingDeadline wholeScheduleSwapDeadline"],
  ["Course", "Course", "code name courseType creditHours recommendedSemester prerequisites lectureHours tutorialHours labHours faculty majors majorSemesters offeringSeasons"],
  ["CourseOffering", "Course offering", "course academicTerm publicationStatus groups instructors eligibleGroups conflictFlags"],
  ["BachelorProject", "Bachelor project", "code title description supervisor majors"],
  ["BachelorOffering", "Bachelor offering", "bachelorProject academicTerm meetings publicationStatus assignedStudent assignedAt"],
  ["Student", "Student", "user studentId studentType major currentSemester academicStanding enrollmentStatus gpa faculty advisingReasons"],
  ["User", "User account", "fullName email role accountStatus"],
  ["AdvisorAssignment", "Advisor assignment", "student advisor status assignedAt endedAt"],
  ["FinancialRecord", "Financial record", "student paymentRequestId recordType amount settlementOption status relevantDate reversalReason reversedFrom transactionReference deferredChargeReference createdBy"],
  ["Schedule", "Student schedule", "student academicTerm scheduleType status entries bachelorProject registeredCreditHours version standardScheduleTemplate readyForStudentReviewAt processedAt reopenedAt reopenReason lastUpdatedBy"],
].map(([name, label, fields]) => ({ name, label, fields, model: require(`../models/${name}`) }));
const byCollection = new Map(definitions.map((item) => [item.model.collection.name, item]));
const keyFor = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const readable = (value) => String(value || "").toLowerCase().replaceAll("_", " ");

async function labelFor(definition, document) {
  if (document.code) return `${document.code}${document.name || document.title ? ` — ${document.name || document.title}` : ""}`;
  if (definition.name === "AcademicTerm") return `${readable(document.season)} ${document.academicYear}`;
  if (definition.name === "User") return `${document.fullName} (${document.email})`;
  if (document.studentId) return document.studentId;
  if (document.course) {
    const course = await mongoose.model("Course").findById(document.course).select("code").lean();
    const term = document.academicTerm && await mongoose.model("AcademicTerm").findById(document.academicTerm).select("season academicYear").lean();
    return `${course?.code || document.course}${term ? ` · ${readable(term.season)} ${term.academicYear}` : ""}`;
  }
  if (document.bachelorProject && definition.name === "BachelorOffering") {
    const project = await mongoose.model("BachelorProject").findById(document.bachelorProject).select("code title").lean();
    return project ? `${project.code} — ${project.title}` : String(document._id);
  }
  if (document.student) {
    const student = await mongoose.model("Student").findById(document.student).select("studentId").lean();
    return `${student?.studentId || document.student}${document.paymentRequestId ? ` · ${document.paymentRequestId}` : ""}`;
  }
  return String(document._id);
}

function detailsFor(definition, document) {
  if (definition.name === "CourseOffering") {
    return (document.groups || []).map((group) =>
      `${group.major ? `${group.major} ` : ""}${readable(group.type)} group ${group.groupNumber}, ${readable(group.day)} ${group.startTime}: ${group.assignedStudentCount || 0}/${group.maximumCapacity} places occupied`
    ).join("; ");
  }
  if (definition.name === "BachelorOffering") return `Status: ${readable(document.publicationStatus)}. ${document.assignedStudent ? "Assigned to a student" : "Available for assignment"}.`;
  if (definition.name === "FinancialRecord") return `${readable(document.recordType)}: ${document.amount} EGP; status: ${readable(document.status)}; ${readable(document.settlementOption)}.`;
  if (definition.name === "Schedule") return `Status: ${readable(document.status)}; version ${document.version || 1}; ${document.registeredCreditHours || 0} registered credit hours.`;
  if (definition.name === "Student") return `${document.studentType}; ${document.major}; semester ${document.currentSemester}; ${readable(document.academicStanding)}.`;
  if (definition.name === "User") return `Role: ${readable(document.role)}; account ${readable(document.accountStatus)}.`;
  if (definition.name === "AdvisorAssignment") return `Assignment ${readable(document.status)}.`;
  return "Review the current record for its details.";
}

async function deliver(recipients, eventKey, notification, createdAt = new Date()) {
  for (const recipient of recipients) {
    const dedupeKey = `admin-activity:${eventKey}:${recipient}`;
    try {
      await Notification.updateOne({ dedupeKey }, { $setOnInsert: {
        ...notification, recipient, dedupeKey, channels: ["IN_APP"], isRead: false,
        createdAt, updatedAt: createdAt,
      } }, { upsert: true, runValidators: true, timestamps: false });
    } catch (error) {
      // Multiple app instances may consume the same committed change.
      if (error.code !== 11000) throw error;
    }
  }
}

const activeAdmins = () => User.find({ role: "ADMINISTRATOR", accountStatus: "ACTIVE" }).distinct("_id");

async function handleAdminChange(change) {
  const definition = byCollection.get(change.ns?.coll);
  if (!definition) return;
  const changedFields = [...Object.keys(change.updateDescription?.updatedFields || {}), ...(change.updateDescription?.removedFields || [])];
  if (change.operationType === "update" && !changedFields.some((field) => definition.fields.split(" ").includes(field.split(".")[0]))) return;
  const recipients = await activeAdmins();
  if (!recipients.length) return;
  const document = change.fullDocument || { _id: change.documentKey._id };
  const deleted = change.operationType === "delete";
  const enrollment = definition.name === "CourseOffering" && changedFields.some((field) => /assignedStudentCount/.test(field));
  const action = deleted ? "deleted" : change.operationType === "insert" ? "created" : enrollment ? "enrollment updated" : "updated";
  const label = change.fullDocument ? await labelFor(definition, document) : String(document._id);
  // updateLookup can return a newer committed version; explicitly describe it
  // as current data, rather than claiming it is an exact historical before/after.
  const changed = [...new Set(changedFields.filter((field) => !["updatedAt", "__v"].includes(field)).map((field) => field.replace(/\.\d+/g, "").replaceAll(".", " / ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()))];
  const message = `${definition.label} ${label} was ${action}.${changed.length ? ` Changed: ${changed.join(", ")}.` : ""}${deleted ? "" : change.fullDocument ? ` Current details: ${detailsFor(definition, document)}` : " The record is no longer available."}`;
  const createdAt = change.wallTime || (change.clusterTime ? new Date(change.clusterTime.getHighBits() * 1000) : new Date());
  await deliver(recipients, keyFor(change._id), {
    type: `ADMIN_${definition.name.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase()}_${deleted ? "DELETED" : "CHANGED"}`,
    title: `${definition.label} ${action}`, message,
    relatedEntity: { entityType: definition.name, entityId: change.documentKey._id },
  }, createdAt);
}

// Existing mutable records cannot prove their past edits. Label them honestly
// as historical record summaries. Actual processing/reopening audit rows below
// can describe their historical actions precisely, with the original date.
async function backfillAdminNotifications(userId) {
  const admin = await User.exists({ _id: userId, role: "ADMINISTRATOR", accountStatus: "ACTIVE" });
  if (!admin) return 0;
  const marker = `history:${userId}`;
  if (await Cursor.exists({ _id: marker, completedAt: { $exists: true } })) return 0;
  let records = 0;
  for (const definition of definitions) {
    const rows = await definition.model.find().select(`${definition.fields} createdAt updatedAt`).sort({ updatedAt: -1, _id: -1 }).limit(3).lean();
    for (const row of rows) {
      const date = row.updatedAt || row.createdAt;
      if (!date) continue;
      await deliver([userId], `history:${definition.name}:${row._id}:${new Date(date).toISOString()}`, {
        type: `ADMIN_HISTORICAL_${definition.name.toUpperCase()}`,
        title: `${definition.label} — historical record`,
        message: `Existing ${definition.label.toLowerCase()}: ${await labelFor(definition, row)}. Saved-record summary: ${detailsFor(definition, row)}`,
        relatedEntity: { entityType: definition.name, entityId: row._id },
      }, new Date(date));
      records++;
    }
  }
  const activities = await require("../models/ScheduleActivity").find().sort({ occurredAt: -1 }).limit(10).lean();
  for (const activity of activities) {
    const student = await mongoose.model("Student").findById(activity.student).select("studentId").lean();
    await deliver([userId], `history:ScheduleActivity:${activity._id}`, {
      type: "ADMIN_SCHEDULE_ACTIVITY_HISTORY", title: `Schedule ${readable(activity.action)}`,
      message: `${student?.studentId || activity.student}: schedule version ${activity.scheduleVersion} was ${readable(activity.action)} by ${activity.staff.fullName}.${activity.reopeningReason ? ` Reason: ${activity.reopeningReason}` : ""}`,
      relatedEntity: { entityType: "ScheduleActivity", entityId: activity._id },
    }, activity.occurredAt);
    records++;
  }
  await Cursor.updateOne({ _id: marker }, { $set: { completedAt: new Date() } }, { upsert: true, runValidators: true });
  return records;
}

async function cleanHistoricalAdminMessages() {
  let changed = 0;
  const rows = Notification.find({ type: /^ADMIN_HISTORICAL_/, message: / \(not a reconstructed change\)/ }).select("message").lean().cursor();
  for await (const row of rows) {
    const result = await Notification.updateOne({ _id: row._id, message: row.message }, {
      $set: { message: row.message.replaceAll(" (not a reconstructed change)", "") },
    }, { runValidators: true, timestamps: false });
    changed += result.modifiedCount;
  }
  return changed;
}

function startAdminNotificationJob({ logger = console, retryMs = 5000 } = {}) {
  let stopped = false;
  let stream;
  let retryTimer;
  let finishRetry;
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const run = async () => {
    while (!stopped) {
      try {
        await Promise.all([Notification.init(), Cursor.init()]);
        await cleanHistoricalAdminMessages();
        const cursor = await Cursor.findById("changes").lean();
        const hello = await mongoose.connection.db.command({ hello: 1 });
        stream = mongoose.connection.db.watch([{ $match: {
          "ns.coll": { $in: [...byCollection.keys()] },
          operationType: { $in: ["insert", "update", "replace", "delete"] },
        } }], { fullDocument: "updateLookup", maxAwaitTimeMS: 1000,
          ...(cursor?.resumeToken ? { resumeAfter: cursor.resumeToken } : { startAtOperationTime: hello.operationTime }),
        });
        // Establish the stream before backfill so changes during startup are retained.
        const firstChange = await stream.tryNext();
        if (firstChange) await handleAdminChange(firstChange);
        if (stream.resumeToken) await Cursor.updateOne({ _id: "changes" }, { $set: { resumeToken: stream.resumeToken } }, { upsert: true, runValidators: true });
        resolveReady();
        for (const admin of await activeAdmins()) await backfillAdminNotifications(admin);
        while (!stopped) {
          const change = await stream.tryNext();
          if (change) await handleAdminChange(change);
          if (change) await Cursor.updateOne({ _id: "changes" }, { $set: { resumeToken: change._id } }, { upsert: true, runValidators: true });
        }
      } catch (error) {
        if (!stopped) {
          logger.error("Administrator notification delivery failed; retrying:", error.message);
          // Oplog retention is finite. Make a real monitoring gap visible,
          // rather than looping forever or claiming its lost events were sent.
          if ([260, 280, 286].includes(error.code)) {
            try {
              const saved = await Cursor.findById("changes").lean();
              await deliver(await activeAdmins(), `monitor-gap:${keyFor(saved?.resumeToken || error.code)}`, {
                type: "ADMIN_MONITORING_INTERRUPTED", title: "Activity notification history interrupted",
                message: "The database no longer retains the last notification checkpoint. Monitoring will resume from current activity. Some changes made during the interruption may be missing; review the managed records and schedule history.",
              });
              await Cursor.deleteOne({ _id: "changes" });
            } catch (recoveryError) { logger.error("Unable to recover administrator notification checkpoint:", recoveryError.message); }
          }
          await new Promise((resolve) => { finishRetry = resolve; retryTimer = setTimeout(resolve, retryMs); retryTimer.unref?.(); });
        }
      } finally { await stream?.close().catch(() => {}); }
    }
  };
  const completion = run();
  return { ready, completion, stop: async () => { stopped = true; clearTimeout(retryTimer); finishRetry?.(); await stream?.close(); await completion; } };
}

module.exports = { backfillAdminNotifications, cleanHistoricalAdminMessages, handleAdminChange, startAdminNotificationJob };
