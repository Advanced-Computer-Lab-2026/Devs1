const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const Schedule = require("../models/Schedule");
const Student = require("../models/Student");
const User = require("../models/User");
const Notification = require("../models/Notification");
const Request = require("../models/WholeScheduleSwapRequest");
const Template = require("../models/StandardScheduleTemplate");

const formatDeadline = date => new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Cairo",
}).format(new Date(date));
const termLabel = term => `${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}`;
const deadlineFields = {
  registrationEndDate: "Registration deadline", advisingDeadline: "Advising deadline",
  wholeScheduleSwapDeadline: "Schedule swapping deadline", termStartDate: "Term start", termEndDate: "Term end",
};

// Shared with swap opening/completion/withdrawal: recipients are actual holders,
// not every student in a lecture group or students from another term.
const getNormalStudentHolders = async (templateIds, academicTerm, excludedStudentIds = []) => {
  const schedules = await Schedule.find({ academicTerm, scheduleType: "STANDARD", status: "PROCESSED",
    standardScheduleTemplate: { $in: templateIds }, student: { $nin: excludedStudentIds } }).select("student").lean();
  const students = await Student.find({ _id: { $in: schedules.map(item => item.student) },
    studentType: "NORMAL", enrollmentStatus: "ACTIVE" }).select("_id").lean();
  return students.map(item => item._id);
};

const changedDeadlines = (term, update) => Object.entries(deadlineFields)
  .filter(([field]) => Object.hasOwn(update, field) && new Date(term[field]).getTime() !== new Date(update[field]).getTime())
  .map(([field, label]) => ({ field, label, previous: term[field], next: update[field] }));

// Membership uses persisted schedules/academic records, independent of whether
// a schedule is processed or a swap request exists. Historical requests also
// retain a connection to their term if an old schedule has since been removed.
const notifyTermDeadlineChange = async (term, changes, session, eventKey = randomUUID()) => {
  const scheduled = await Schedule.find({ academicTerm: term._id }).distinct("student").session(session);
  const recorded = await AcademicRecord.find({ academicTerm: term._id }).distinct("student").session(session);
  const requesters = await Request.find({ academicTerm: term._id }).distinct("requester").session(session);
  const students = await Student.find({ _id: { $in: [...scheduled, ...recorded, ...requesters] },
    studentType: "NORMAL", enrollmentStatus: "ACTIVE" }).select("user").session(session).lean();
  const users = await User.find({ _id: { $in: students.map(item => item.user) }, role: "STUDENT", accountStatus: "ACTIVE" })
    .select("_id").session(session).lean();
  const message = `Academic deadlines for ${termLabel(term)} have changed. ${changes.map(change =>
    `${change.label}: ${formatDeadline(change.previous)} → ${formatDeadline(change.next)} (Cairo time).`).join(" ")} Please review the updated dates before taking action.`;
  if (users.length) await Notification.insertMany(users.map(user => ({ recipient: user._id,
    type: "ACADEMIC_TERM_DEADLINE_CHANGED", title: "Academic term deadline updated", message, channels: ["IN_APP"],
    relatedEntity: { entityType: "AcademicTerm", entityId: term._id }, dedupeKey: `term-deadline:${eventKey}:${user._id}` })), { session });
};

const deliverSwapEvent = async (requestId, type) => mongoose.connection.transaction(async session => {
  const expired = type === "SWAP_REQUEST_EXPIRED";
  const marker = expired ? "deadlineExpiryNotifiedAt" : "withdrawalNotifiedAt";
  const request = await Request.findOne({ _id: requestId, status: expired ? "EXPIRED" : "WITHDRAWN",
    [marker]: { $exists: false }, ...(expired ? { invalidatedAt: { $exists: false } } : {}) }).session(session);
  if (!request) return;
  const term = await AcademicTerm.findById(request.academicTerm).session(session).lean();
  if (!term) return;
  const templates = request.desiredScheduleSnapshots.flatMap(option => [option.template, ...(option.compatibleTemplates || [])]);
  if (!templates.length) {
    const source = await Template.findById(request.currentTemplate).session(session).lean();
    if (source) {
      const candidates = await Template.find({ academicTerm: request.academicTerm, major: source.major, semester: source.semester }).session(session).lean();
      const courses = new Set(request.currentScheduleSnapshot.map(entry => String(entry.course)));
      for (const candidate of candidates) {
        const groups = [...new Set(candidate.courses.map(entry => entry.lectureGroupNumber))];
        if (groups.length === 1 && request.desiredGroupNumbers.includes(groups[0]) && candidate.courses.length === courses.size &&
          candidate.courses.every(entry => courses.has(String(entry.course)))) templates.push(candidate._id);
      }
    }
  }
  const schedules = await Schedule.find({ academicTerm: request.academicTerm, scheduleType: "STANDARD", status: "PROCESSED",
    standardScheduleTemplate: { $in: templates } }).select("student").session(session).lean();
  // Include previously notified students even if they have since changed schedule.
  const previous = await Notification.find({ type: "SWAP_REQUEST_RECEIVED",
    "relatedEntity.entityType": "WholeScheduleSwapRequest", "relatedEntity.entityId": request._id })
    .select("recipient").session(session).lean();
  const students = await Student.find({ studentType: "NORMAL", enrollmentStatus: "ACTIVE", $or: [
    { _id: { $in: [request.requester, ...schedules.map(item => item.student)] } },
    { user: { $in: previous.map(item => item.recipient) } },
  ] }).select("user").session(session).lean();
  const users = await User.find({ _id: { $in: students.map(item => item.user) }, role: "STUDENT", accountStatus: "ACTIVE" })
    .select("_id").session(session).lean();
  const requester = students.find(item => String(item._id) === String(request.requester));
  const when = expired ? request.expiredAt : request.withdrawnAt;
  const title = expired ? "Schedule swap request expired" : "Schedule swap request withdrawn";
  const eventKey = `${type}:${request._id}:${when?.toISOString() || "legacy"}`;
  if (users.length) await Notification.insertMany(users.map(user => {
    const mine = String(requester?.user) === String(user._id);
    const message = expired
      ? `${mine ? "Your schedule swap request" : "A schedule swap request involving your schedule"} for ${termLabel(term)} has expired because the normal-student schedule swapping deadline (${formatDeadline(term.wholeScheduleSwapDeadline)}, Cairo time) has passed. This request can no longer be completed.`
      : mine ? `Your schedule swap request for ${termLabel(term)} was withdrawn successfully and is no longer available to other students.`
        : `A schedule swap request involving your schedule for ${termLabel(term)} was withdrawn by its requester and is no longer available.`;
    return { recipient: user._id, type, title, message, channels: ["IN_APP"],
      relatedEntity: { entityType: "WholeScheduleSwapRequest", entityId: request._id }, dedupeKey: `${eventKey}:${user._id}` };
  }), { session });
  request[marker] = new Date();
  await request.save({ session });
});

const deliverPendingSwapEvents = async (scope = {}) => {
  for (const [status, marker, type] of [
    ["EXPIRED", "deadlineExpiryNotifiedAt", "SWAP_REQUEST_EXPIRED"],
    ["WITHDRAWN", "withdrawalNotifiedAt", "SWAP_REQUEST_WITHDRAWN"],
  ]) {
    const pending = await Request.find({ ...scope, status, [marker]: { $exists: false },
      ...(status === "EXPIRED" ? { invalidatedAt: { $exists: false } } : {}) }).select("_id").limit(200).lean();
    for (const request of pending) {
      try { await deliverSwapEvent(request._id, type); }
      catch (error) { console.error("Swap notification delivery will be retried:", error.message); }
    }
  }
};

const syncSwapRequestDeadlineStatuses = async (term, requester = null, now = new Date()) => {
  const scope = { academicTerm: term._id, ...(requester ? { requester } : {}) };
  if (now > new Date(term.wholeScheduleSwapDeadline)) {
    await Request.updateMany({ ...scope, status: "OPEN" }, { $set: { status: "EXPIRED", expiredAt: now } }, { runValidators: true });
    await Request.updateMany({ ...scope, status: "EXPIRED", "desiredScheduleSnapshots.status": "OPEN" }, { $set: {
      "desiredScheduleSnapshots.$[option].status": "EXPIRED",
      "desiredScheduleSnapshots.$[option].resolutionNote": "The schedule swapping deadline has passed.",
      "desiredScheduleSnapshots.$[option].resolvedAt": now } },
    { runValidators: true, arrayFilters: [{ "option.status": "OPEN" }] });
  } else {
    // Preserve existing deadline-extension behavior: reopen the latest expired
    // request only when there is no newer open request. Template-invalidated
    // requests must never be revived by extending a deadline.
    const expired = await Request.find({ ...scope, status: "EXPIRED", invalidatedAt: { $exists: false } })
      .sort({ submittedAt: -1, _id: -1 }).select("_id requester desiredScheduleSnapshots").lean();
    const open = await Request.find({ academicTerm: term._id, status: "OPEN", requester: { $in: expired.map(item => item.requester) } }).select("requester").lean();
    const active = new Set(open.map(item => String(item.requester)));
    for (const request of expired) {
      if (active.has(String(request.requester))) continue;
      const result = await Request.updateOne({ _id: request._id, status: "EXPIRED", invalidatedAt: { $exists: false } }, {
        $set: { status: "OPEN", ...(request.desiredScheduleSnapshots ? { "desiredScheduleSnapshots.$[option].status": "OPEN" } : {}) },
        $unset: { expiredAt: "", deadlineExpiryNotifiedAt: "", ...(request.desiredScheduleSnapshots ? { "desiredScheduleSnapshots.$[option].resolvedAt": "", "desiredScheduleSnapshots.$[option].resolutionNote": "" } : {}) },
      }, { runValidators: true, ...(request.desiredScheduleSnapshots ? { arrayFilters: [{ "option.status": "EXPIRED" }] } : {}) });
      if (result.modifiedCount) active.add(String(request.requester));
    }
  }
  await deliverPendingSwapEvents(scope);
};

const runSwapDeadlineCheck = async (now = new Date()) => {
  const terms = await AcademicTerm.find({ wholeScheduleSwapDeadline: { $lt: now } }).lean();
  for (const term of terms) await syncSwapRequestDeadlineStatuses(term, null, now);
  await deliverPendingSwapEvents();
};

const startSwapDeadlineJob = ({ intervalMs = 60_000, logger = console } = {}) => {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await runSwapDeadlineCheck(); }
    catch (error) { logger.error("Swap deadline check failed:", error.message); }
    finally { running = false; }
  };
  const firstRun = run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer), runNow: run, firstRun };
};

module.exports = { changedDeadlines, notifyTermDeadlineChange, getNormalStudentHolders,
  syncSwapRequestDeadlineStatuses, deliverSwapEvent, deliverPendingSwapEvents, runSwapDeadlineCheck, startSwapDeadlineJob };
