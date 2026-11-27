// Real Express/Joi/auth/Mongoose using only a disposable local replica set.
const assert = require("node:assert/strict");
const http = require("supertest");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const Template = require("../../src/models/StandardScheduleTemplate");
const Request = require("../../src/models/WholeScheduleSwapRequest");
const Term = require("../../src/models/AcademicTerm");
const Notification = require("../../src/models/Notification");
const { syncSwapRequestDeadlineStatuses, runSwapDeadlineCheck, deliverPendingSwapEvents, startSwapDeadlineJob } = require("../../src/services/swapDeadlineService");

(async () => {
  await startDb();
  let server;
  try {
    const data = await seed();
    await Notification.syncIndexes();
    const { term, viewers, courses: { cA }, offerings: { offA } } = data;
    const actor = await Student.findOne({ user: viewers.normal.id });
    let number = 100;
    const makeStudent = async (type = "NORMAL", state = "ACTIVE") => {
      number++;
      const user = await User.create({ username: `swap-notice-${number}`, fullName: `Swap Student ${number}`,
        email: `swap${number}@student.guc.edu.eg`, passwordHash: "isolated", role: "STUDENT", accountStatus: "ACTIVE" });
      return Student.create({ user: user._id, studentId: `61-${String(number).padStart(5, "0")}`, studentType: type,
        major: "CS", currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", enrollmentStatus: state });
    };
    const entries = group => [{ course: cA._id, courseOffering: offA._id, lectureGroupNumber: group, creditHours: 2 }];
    const templates = [];
    for (const group of [1, 2]) templates.push(await Template.create({ academicTerm: term._id, major: "CS", semester: 5,
      studyGroup: String(group), groupNumber: group, courses: entries(group), registeredCreditHours: 2, publicationStatus: "PUBLISHED" }));
    const assign = (student, template = templates[1], status = "PROCESSED", academicTerm = term._id) => Schedule.create({ student: student._id,
      academicTerm, scheduleType: "STANDARD", status, standardScheduleTemplate: template._id,
      registeredCreditHours: 2, entries: entries(template.groupNumber) });
    await assign(actor, templates[0]);
    const holders = [];
    for (let index = 0; index < 5; index++) { const student = await makeStudent(); holders.push(student); await assign(student); }
    const uninvolved = await makeStudent(); await assign(uninvolved, templates[0], "NOT_STARTED");
    const inactive = await makeStudent("NORMAL", "INACTIVE"); await assign(inactive);
    const otherTerm = await Term.create({ ...Object.fromEntries(Object.entries(term.toObject()).filter(([key]) => !["_id", "createdAt", "updatedAt", "__v"].includes(key))),
      academicYear: "2027/2028", season: "SPRING", termStartDate: new Date(Date.now() + 100 * 864e5), termEndDate: new Date(Date.now() + 200 * 864e5),
      teachingStartDate: new Date(Date.now() + 110 * 864e5), teachingEndDate: new Date(Date.now() + 190 * 864e5),
      advisingDeadline: new Date(Date.now() + 105 * 864e5), wholeScheduleSwapDeadline: new Date(Date.now() + 120 * 864e5) });
    const outsider = await makeStudent(); await assign(outsider, templates[0], "PROCESSED", otherTerm._id);
    const app = buildApp();
    const api = (method, path, viewer = viewers.normal) => http(app)[method](path).set("Authorization", bearer(viewer));
    const base = "/api/schedules/me/swap-requests";
    const create = async () => {
      const result = await api("post", base).send({ desiredTemplateIds: [String(templates[1]._id)] });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      return result.body.requestId;
    };
    const count = (type, requestId) => Notification.countDocuments({ type, ...(requestId ? { "relatedEntity.entityId": requestId } : {}) });
    const first = await create();
    assert.equal(await count("SWAP_REQUEST_RECEIVED", first), 5);
    assert.equal((await http(app).delete(`${base}/${first}`)).status, 401);
    assert.equal((await api("delete", `${base}/${first}`, viewers.advisor)).status, 403);
    assert.equal((await api("delete", `${base}/bad-id`)).status, 400);
    assert.equal((await api("delete", `${base}/${first}`, { id: String(holders[0].user), role: "STUDENT" })).status, 404);
    assert.equal(await count("SWAP_REQUEST_WITHDRAWN", first), 0);
    const withdrawals = await Promise.all([api("delete", `${base}/${first}`), api("delete", `${base}/${first}`)]);
    assert.equal(withdrawals.filter(result => result.status === 200).length, 1);
    assert(withdrawals.some(result => [404, 409].includes(result.status)));
    assert.equal(await count("SWAP_REQUEST_WITHDRAWN", first), 6);
    const mine = await Notification.findOne({ type: "SWAP_REQUEST_WITHDRAWN", recipient: actor.user, "relatedEntity.entityId": first });
    assert.match(mine.message, /Your schedule swap request.*withdrawn successfully/);
    assert.equal(mine.isRead, false); assert.deepEqual([...mine.channels], ["IN_APP"]);
    const persistedKey = (await Notification.findById(mine._id).select("+dedupeKey")).dedupeKey;
    await assert.rejects(Notification.create({ recipient: mine.recipient, type: mine.type, title: "Duplicate", message: "Duplicate", dedupeKey: persistedKey }), error => error.code === 11000);
    const inbox = await api("get", "/api/notifications");
    assert.equal(inbox.status, 200);
    assert(JSON.stringify(inbox.body).includes(String(mine._id)));
    assert.equal((await api("patch", `/api/notifications/${mine._id}/read`, { id: String(holders[0].user), role: "STUDENT" })).status, 404);
    await Promise.all([deliverPendingSwapEvents(), deliverPendingSwapEvents()]);
    assert.equal(await count("SWAP_REQUEST_WITHDRAWN", first), 6);
    assert.equal((await api("delete", `${base}/${first}`)).status, 404);
    console.log("PASS withdrawal: requester + five holders, persistent private inbox, authentication/Joi/ownership, idempotency");

    const legacyNotice = await Notification.create({
      recipient: actor.user, type: "ACADEMIC_TERM_DEADLINE_CHANGED", title: "Legacy deadline update",
      message: "Advising deadline: 2 Sept 2026, 5:08 pm → 7 Oct 2026, 9:12 am (Cairo time).",
      channels: ["IN_APP"],
    });
    const formattedMessage = "Advising deadline: 02/09/2026, 5:08 PM → 07/10/2026, 9:12 AM (Cairo time).";
    const legacyInbox = await api("get", "/api/notifications");
    assert.equal(legacyInbox.body.notifications.find((notice) => notice._id === String(legacyNotice._id)).message, formattedMessage);
    const marked = await api("patch", `/api/notifications/${legacyNotice._id}/read`);
    assert.equal(marked.body.notification.message, formattedMessage);
    assert.equal((await Notification.findById(legacyNotice._id)).message, legacyNotice.message);
    await legacyNotice.deleteOne();
    console.log("PASS existing deadline notices use day-first dates in inbox and mark-as-read responses");

    const second = await create();
    // A previously notified student stays involved even after changing template.
    await Schedule.updateOne({ student: holders[0]._id }, { $set: { standardScheduleTemplate: templates[0]._id, entries: entries(1) } }, { runValidators: true });
    const deadline = term.wholeScheduleSwapDeadline;
    await syncSwapRequestDeadlineStatuses(term, null, new Date(deadline));
    assert.equal((await Request.findById(second)).status, "OPEN");
    await Promise.all([syncSwapRequestDeadlineStatuses(term, null, new Date(+deadline + 1)), syncSwapRequestDeadlineStatuses(term, null, new Date(+deadline + 1))]);
    await deliverPendingSwapEvents();
    assert.equal(await count("SWAP_REQUEST_EXPIRED", second), 6);
    const expired = await Request.findById(second);
    assert.equal(expired.status, "EXPIRED"); assert(expired.deadlineExpiryNotifiedAt);
    assert(expired.desiredScheduleSnapshots.every(option => option.status === "EXPIRED"));
    const notice = await Notification.findOne({ type: "SWAP_REQUEST_EXPIRED", recipient: actor.user });
    assert.match(notice.message, /Your schedule swap request.*expired.*deadline/);
    assert.match(notice.message, /Cairo time/);
    assert.equal(await Notification.countDocuments({ type: "SWAP_REQUEST_EXPIRED", recipient: { $in: [uninvolved.user, inactive.user, outsider.user] } }), 0);
    console.log("PASS expiry: exact boundary, concurrent checks, all affected recipients, former holders, no unrelated students");

    const termPath = `/api/academic-terms/${term._id}`;
    assert.equal((await api("put", termPath).send({ wholeScheduleSwapDeadline: new Date(+deadline + 864e5) })).status, 403);
    assert.equal((await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: "invalid" })).status, 400);
    assert.equal((await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: new Date(+term.termEndDate + 864e5) })).status, 400);
    assert.equal(await count("ACADEMIC_TERM_DEADLINE_CHANGED"), 0);
    const future = new Date(+deadline + 864e5);
    let response = await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: future });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(await count("ACADEMIC_TERM_DEADLINE_CHANGED"), 7);
    assert(await Notification.exists({ type: "ACADEMIC_TERM_DEADLINE_CHANGED", recipient: uninvolved.user }));
    assert.equal(await Notification.countDocuments({ type: "ACADEMIC_TERM_DEADLINE_CHANGED", recipient: { $in: [inactive.user, outsider.user] } }), 0);
    assert.equal((await Request.findById(second)).status, "OPEN");
    assert((await Request.findById(second)).desiredScheduleSnapshots.every(option => option.status === "OPEN"));
    response = await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: future });
    assert.equal(response.status, 200); assert.equal(await count("ACADEMIC_TERM_DEADLINE_CHANGED"), 7);
    console.log("PASS deadline update: all seven linked normal students including nonparticipants/unprocessed, no duplicates on no-op, extension revival and schema/role validation");

    // Atomicity: failure to persist the notices must roll back the deadline edit.
    const insert = Notification.insertMany;
    Notification.insertMany = async () => { throw new Error("Simulated notification storage outage"); };
    try {
      response = await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: new Date(+future + 864e5) });
      assert.equal(response.status, 400);
      assert.equal(+(await Term.findById(term._id)).wholeScheduleSwapDeadline, +future);
    } finally { Notification.insertMany = insert; }
    // Shortening to the past updates deadlines and expires affected requests immediately.
    response = await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: new Date(Date.now() - 1000) });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(await count("ACADEMIC_TERM_DEADLINE_CHANGED"), 14);
    assert.equal(await count("SWAP_REQUEST_EXPIRED", second), 12, "A genuine second expiry has its own notices");
    await runSwapDeadlineCheck(); await runSwapDeadlineCheck();
    assert.equal(await count("SWAP_REQUEST_EXPIRED", second), 12);
    console.log("PASS atomic deadline/notices rollback, immediate expiry on shortened deadline, second expiry cycle, periodic idempotency");

    // Pending lifecycle deliveries survive failures; status is not rolled back.
    await Request.updateOne({ _id: second }, { $unset: { deadlineExpiryNotifiedAt: "" } }, { runValidators: true });
    await Notification.deleteMany({ type: "SWAP_REQUEST_EXPIRED", "relatedEntity.entityId": second });
    Notification.insertMany = async () => { throw new Error("Simulated retryable outage"); };
    try { await deliverPendingSwapEvents(); assert(!(await Request.findById(second)).deadlineExpiryNotifiedAt); }
    finally { Notification.insertMany = insert; }
    await runSwapDeadlineCheck();
    assert.equal(await count("SWAP_REQUEST_EXPIRED", second), 6);
    assert((await Request.findById(second)).deadlineExpiryNotifiedAt);
    const job = startSwapDeadlineJob({ intervalMs: 3600e3 });
    await job.firstRun; job.stop();
    assert.equal(await count("SWAP_REQUEST_EXPIRED", second), 6);
    console.log("PASS durable retry after delivery failure and startup background check; no shared DB or emails");

    const otherDeadlines = {
      registrationEndDate: new Date(+term.registrationEndDate + 3600e3),
      advisingDeadline: new Date(+term.advisingDeadline + 864e5),
    };
    response = await api("put", termPath, viewers.admin).send(otherDeadlines);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(await count("ACADEMIC_TERM_DEADLINE_CHANGED"), 21);
    const changedNotice = await Notification.findOne({ type: "ACADEMIC_TERM_DEADLINE_CHANGED", recipient: uninvolved.user }).sort({ createdAt: -1 });
    assert.match(changedNotice.message, /Registration deadline/); assert.match(changedNotice.message, /Advising deadline/);
    response = await api("put", termPath, viewers.admin).send(otherDeadlines);
    assert.equal(response.status, 200); assert.equal(await count("ACADEMIC_TERM_DEADLINE_CHANGED"), 21);
    assert.equal((await api("post", base).send({ desiredTemplateIds: [String(templates[1]._id)], withdrawalNotifiedAt: new Date() })).status, 400);
    await assert.rejects(Request.updateOne({ _id: second }, { $set: { deadlineExpiryNotifiedAt: "invalid-date" } }, { runValidators: true }));
    console.log("PASS registration/advising deadline notices, combined-edit single delivery, no-op suppression and protected notification markers");

    // Ensure the established successful swap and its two completion notices still work.
    response = await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: future });
    assert.equal(response.status, 200);
    assert.equal((await api("delete", `${base}/${second}`)).status, 200);
    const completedId = await create();
    response = await api("post", `${base}/${completedId}/complete`, { id: String(holders[1].user), role: "STUDENT" });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal((await Request.findById(completedId)).status, "COMPLETED");
    assert.equal((await Request.findById(first)).status, "WITHDRAWN");
    assert.equal(await count("SWAP_REQUEST_EXPIRED", first), 0);
    assert.equal(await count("SWAP_REQUEST_COMPLETED", completedId), 2);
    response = await api("put", termPath, viewers.admin).send({ wholeScheduleSwapDeadline: new Date(Date.now() - 1000) });
    assert.equal(response.status, 200);
    await runSwapDeadlineCheck();
    assert.equal(await count("SWAP_REQUEST_EXPIRED", completedId), 0);
    assert.equal((await Request.findById(completedId)).status, "COMPLETED");
    console.log("PASS successful processed-schedule swap, both completion notices, terminal requests never expired");

    assert(await Notification.exists({ type: "LINKED_ACADEMIC_TERM_UPDATED", recipient: viewers.advisor.id }));
    assert(await Notification.exists({ type: "LINKED_ACADEMIC_TERM_UPDATED", recipient: viewers.student1.id }));
    assert.equal(await Notification.countDocuments({ type: "LINKED_ACADEMIC_TERM_UPDATED", recipient: actor.user }), 0);
    const requesterView = { id: String(holders[0].user), role: "STUDENT" };
    await Term.updateOne({ _id: term._id }, { $set: { wholeScheduleSwapDeadline: future } }, { runValidators: true });
    response = await api("post", base, requesterView).send({ desiredTemplateIds: [String(templates[1]._id)] });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const lateId = response.body.requestId;
    const expectedLateRecipients = await count("SWAP_REQUEST_RECEIVED", lateId) + 1;
    await Term.updateOne({ _id: term._id }, { $set: { wholeScheduleSwapDeadline: new Date(Date.now() - 1000) } }, { runValidators: true });
    response = await api("post", `${base}/${lateId}/complete`, { id: String(holders[2].user), role: "STUDENT" });
    assert.equal(response.status, 403, JSON.stringify(response.body));
    assert.equal(await count("SWAP_REQUEST_EXPIRED", lateId), expectedLateRecipients);
    assert((await Request.findById(lateId)).desiredScheduleSnapshots.every(option => option.status === "EXPIRED"));
    // Historical requests without destination snapshots are still supported.
    const historical = (await Request.findById(lateId)).toObject();
    for (const key of ["_id", "expiredAt", "deadlineExpiryNotifiedAt", "createdAt", "updatedAt", "__v"]) delete historical[key];
    const legacy = await Request.create({ ...historical, requester: holders[1]._id, status: "OPEN", desiredScheduleSnapshots: [] });
    const invalidated = await Request.create({ ...historical, requester: uninvolved._id, status: "EXPIRED", invalidatedAt: new Date(), expiredAt: new Date(), desiredScheduleSnapshots: [] });
    await runSwapDeadlineCheck();
    assert.equal(await count("SWAP_REQUEST_EXPIRED", legacy._id), expectedLateRecipients);
    assert.equal(await count("SWAP_REQUEST_EXPIRED", invalidated._id), 0);
    console.log("PASS late completion creates expiry notices; legacy snapshots supported; template invalidation excluded; advisor/advising term notices preserved");
    if (process.argv.includes("--ui")) {
      const path = require("node:path");
      const { pathToFileURL } = require("node:url");
      server = app.listen(0, "127.0.0.1");
      await new Promise(resolve => server.once("listening", resolve));
      const { verifySwapNotificationInbox } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSwapDeadlineNotifications.mjs")).href);
      const viewer = { ...viewers.normal, fullName: "Normal Student", studentType: "NORMAL" };
      await verifySwapNotificationInbox({ baseUrl: `http://127.0.0.1:${server.address().port}`, viewer, token: bearer(viewer).slice(7) });
    }
  } finally { if (server) await new Promise(resolve => server.close(resolve)); await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
