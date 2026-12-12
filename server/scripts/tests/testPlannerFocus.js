// Every write is confined to a disposable local MongoDB replica set.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");
const { DateTime, Settings } = require("luxon");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const Task = require("../../src/models/PlannerTask");
const Session = require("../../src/models/PlannerFocusSession");
const Category = require("../../src/models/PlannerCategory");
const Student = require("../../src/models/Student");
(async () => {
  await startDb();
  const previousNow = Settings.now;
  let timestamp = Date.UTC(2026, 11, 9, 10);
  try {
    const fixture = await seed({ scheduleStatus: "PROCESSED" });
    await Session.syncIndexes();
    const owner = await Student.findOne({ user: fixture.viewers.normal.id });
    await Student.updateOne({ _id: fixture.students.s2._id }, { $set: { studentType: "NORMAL" } });
    const app = buildApp();
    Settings.now = () => timestamp;
    const call = async (method, url, body, status = 200, viewer = fixture.viewers.normal) => {
      let req = request(app)[method](`/api/planner${url}`);
      if (viewer) req = req.set("Authorization", bearer(viewer));
      if (body) req = req.send(body);
      const response = await req;
      assert.equal(response.status, status, JSON.stringify(response.body)); return response.body;
    };
    const makeTask = (title, extra = {}) => Task.create({ owner: owner._id, title, requestId: crypto.randomUUID(), ...extra });
    const timed = (day, time) => ({ scheduledDate: day, scheduledTime: time, scheduledStart: DateTime.fromISO(`${day}T${time}`, { zone: "Africa/Cairo" }).toJSDate(), durationMinutes: 60 });
    const first = await makeTask("Study algorithms", timed("2026-12-09", "08:00"));
    await makeTask("Read notes", timed("2026-12-09", "16:00"));
    await makeTask("Date-only task", { scheduledDate: "2026-12-09" });
    await makeTask("Tomorrow", { scheduledDate: "2026-12-10" });
    await makeTask("Already done", { scheduledDate: "2026-12-09", completed: true });
    const pending = await makeTask("Pending essay", { durationMinutes: 15 });
    const noDuration = await makeTask("No duration");
    const foreign = await Task.create({ owner: fixture.students.s2._id, title: "Foreign", requestId: crypto.randomUUID() });
    assert.equal((await call("get", "/focus")).session, null);
    const todayTasks = await call("get", "/focus/tasks");
    assert.deepEqual(todayTasks.tasks.map(task => task.title), ["Study algorithms", "Read notes", "Date-only task", "Already done"]);
    assert.equal(todayTasks.total, 4);
    const completedTask = todayTasks.tasks.find(task => task.title === "Already done");
    assert.equal(completedTask.completed, true);
    await call("post", "/focus", { taskId: completedTask.id, requestId: crypto.randomUUID() }, 409);
    const tomorrowTasks = await call("get", "/focus/tasks?date=2026-12-10");
    assert.equal(tomorrowTasks.date, "2026-12-10");
    assert.deepEqual(tomorrowTasks.tasks.map(task => task.title), ["Tomorrow"]);
    assert.equal(tomorrowTasks.total, 1);
    await makeTask("Past timed task", timed("2026-12-08", "23:45"));
    await Task.updateOne({ _id: foreign._id }, { $set: { scheduledDate: "2026-12-08" } });
    assert.deepEqual((await call("get", "/focus/tasks?date=2026-12-08")).tasks.map(task => task.title), ["Past timed task"]);
    assert.equal((await call("get", "/focus/tasks?date=2026-12-07")).total, 0);
    for (const date of ["2026-02-30", "invalid", "2026-13-01"]) await call("get", `/focus/tasks?date=${date}`, null, 400);
    await call("get", "/focus", null, 401, null);
    await call("get", "/focus", null, 200, fixture.viewers.student1);
    for (const viewer of [fixture.viewers.advisor, fixture.viewers.admin]) await call("get", "/focus", null, 403, viewer);
    await call("get", "/focus/tasks?page=0", null, 400);
    for (const body of [{}, { taskId: String(first._id), durationMinutes: 0, requestId: crypto.randomUUID() }, { taskId: String(first._id), durationMinutes: 1.5, requestId: crypto.randomUUID() }, { taskId: String(first._id), durationMinutes: 1441, requestId: crypto.randomUUID() }, { taskId: String(first._id), durationMinutes: 1, requestId: crypto.randomUUID(), owner: String(owner._id) }]) await call("post", "/focus", body, 400);
    await call("post", "/focus", { taskId: String(foreign._id), requestId: crypto.randomUUID() }, 404);
    await call("post", "/focus", { taskId: String(noDuration._id), requestId: crypto.randomUUID() }, 409);
    for (const [field, value] of [["workMinutes", 0], ["workMinutes", 1], ["workMinutes", 26], ["breakMinutes", 1], ["breakMinutes", 6], ["workMinutes", 1.5], ["workMinutes", 1441], ["workMinutes", null], ["breakMinutes", -1], ["breakMinutes", 1.5], ["breakMinutes", 1441]]) {
      await call("post", "/focus", { taskId: String(first._id), requestId: crypto.randomUUID(), [field]: value }, 400);
    }
    const validSession = { owner: owner._id, task: first._id, taskTitle: first.title, requestId: crypto.randomUUID(), durationMinutes: 60, remainingMs: 3600000, runStartedAt: new Date(timestamp), workMinutes: 25, breakMinutes: 5 };
    for (const extra of [{ workMinutes: 0 }, { workMinutes: 20, breakMinutes: 5 }, { workMinutes: 26 }, { breakMinutes: 6 }, { breakMinutes: 1.5 }, { workMinutes: 1441 }, { breakMinutes: null }, { workMinutes: 60, breakMinutes: 5 }, { workMinutes: 35, breakMinutes: 30 }]) {
      await assert.rejects(new Session({ ...validSession, ...extra }).validate(), { name: "ValidationError" });
    }
    await call("post", "/focus", { taskId: String(first._id), workMinutes: 20, breakMinutes: 5, requestId: crypto.randomUUID() }, 400);
    const input = { taskId: String(first._id), requestId: crypto.randomUUID() };
    for (const config of [{ workMinutes: 60, breakMinutes: 5 }, { workMinutes: 35, breakMinutes: 30 }, { workMinutes: 75, breakMinutes: 5 }]) {
      const rejected = await call("post", "/focus", { ...input, ...config }, 400);
      assert.match(rejected.message, /cannot exceed the task duration/);
    }
    assert.equal(await Session.countDocuments({ owner: owner._id }), 0, "Invalid cycles never create sessions");
    await new Session({ ...validSession, workMinutes: 55, breakMinutes: 5 }).validate();
    await assert.rejects(new Session({ ...validSession, workMinutes: 25, breakMinutes: 0 }).validate(), { name: "ValidationError" });
    await call("post", "/focus", { taskId: String(first._id), workMinutes: 25, breakMinutes: 0, requestId: crypto.randomUUID() }, 400);
    let session = (await call("post", "/focus", input, 201)).session;
    assert.equal(session.status, "RUNNING"); assert.equal(session.remainingMs, 3600000); assert.equal(session.durationMinutes, first.durationMinutes);
    assert.equal(session.workMinutes, 25); assert.equal(session.breakMinutes, 5);
    assert.equal((await call("post", "/focus", input, 201)).session.id, session.id);
    const assertCompletionBlocked = async () => {
      const before = await Task.findById(first._id).lean();
      const blocked = await call("patch", `/tasks/${first._id}`, { completed: true, revision: before.revision }, 409);
      assert.equal(blocked.code, "FOCUS_SESSION_ACTIVE");
      const after = await Task.findById(first._id).lean();
      assert.equal(after.completed, false);
      assert.equal(after.completedAt, null);
      assert.equal(after.revision, before.revision, "Blocked completion leaves the task unchanged");
      const taskSessions = await call("get", `/tasks/${first._id}/sessions`);
      assert(taskSessions.sessions.some(item => item.id === session.id && item.status === session.status), "Task details include the current active or paused session");
      assert(taskSessions.sessions.every(item => item.taskId === String(first._id)));
    };
    await assertCompletionBlocked();
    const unrelated = await makeTask("Unrelated task", { durationMinutes: 15 });
    assert.equal((await call("patch", `/tasks/${unrelated._id}`, { completed: true, revision: unrelated.revision })).task.completed, true, "Another task's session does not prevent completion");
    await call("post", "/focus", { ...input, workMinutes: 20 }, 409);
    await call("post", "/focus", { ...input, breakMinutes: 10 }, 409);
    await call("post", "/focus", { ...input, taskId: String(pending._id) }, 409);
    await call("post", "/focus", { ...input, requestId: crypto.randomUUID() }, 409);
    await call("post", `/focus/${session.id}`, { action: "pause", revision: 0 }, 404, fixture.viewers.student2);
    timestamp += 20000;
    session = (await call("get", "/focus")).session; assert.equal(session.remainingMs, 3580000);
    session = (await call("post", `/focus/${session.id}`, { action: "pause", revision: session.revision })).session;
    assert.equal(session.status, "PAUSED"); assert.equal(session.elapsedMs, 20000);
    await assertCompletionBlocked();
    timestamp += 60000;
    assert.equal((await call("get", "/focus")).session.remainingMs, 3580000, "Paused time is not counted");
    await call("post", `/focus/${session.id}`, { action: "resume", revision: session.revision - 1 }, 409);
    session = (await call("post", `/focus/${session.id}`, { action: "resume", revision: session.revision })).session;
    session = (await call("post", `/focus/${session.id}`, { action: "end", revision: session.revision })).session;
    assert.equal(session.status, "REVIEW"); assert.equal((await Task.findById(first._id)).completed, false);
    const endedTask = await Task.findById(first._id);
    const completedAfterEnd = (await call("patch", `/tasks/${first._id}`, { completed: true, revision: endedTask.revision })).task;
    assert.equal(completedAfterEnd.completed, true, "Plan completion is allowed once the session has ended");
    await call("patch", `/tasks/${first._id}`, { completed: false, revision: completedAfterEnd.revision });
    session = (await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision })).session;
    assert.equal(session.status, "FINISHED"); assert.equal(session.outcome, "LATER");
    assert.equal((await Task.findById(first._id)).scheduledStart.toISOString(), new Date(first.scheduledStart).toISOString(), "Focus preserves the Plan schedule");
    session = (await call("post", "/focus", { ...input, requestId: crypto.randomUUID() }, 201)).session;
    timestamp += 25 * 60000;
    session = (await call("get", "/focus")).session;
    assert.equal(session.remainingMs, 35 * 60000, "The first break consumes the existing session time");
    assert.equal(session.workMinutes, 25); assert.equal(session.breakMinutes, 5);
    timestamp += 5 * 60000;
    assert.equal((await call("get", "/focus")).session.remainingMs, 30 * 60000);
    timestamp += 30 * 60000;
    session = (await call("get", "/focus")).session;
    assert.equal(session.status, "REVIEW"); assert.equal(session.remainingMs, 0); assert.equal(session.elapsedMs, 3600000);
    assert.equal((await Task.findById(first._id)).completed, false, "Timer expiry does not complete a task");
    assert.equal((await Task.findById(first._id)).completedAt, null, "Timer expiry does not record completion");
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "bad", revision: session.revision }, 400);
    const taskRevision = (await Task.findById(first._id)).revision;
    session = (await call("post", `/focus/${session.id}`, { action: "review", outcome: "COMPLETE", revision: session.revision })).session;
    assert.equal(session.task.completed, true); assert.equal(session.task.revision, taskRevision + 1);
    assert.equal(session.task.completedAt, new Date(timestamp).toISOString(), "Focus review records the actual completion time");
    assert.equal((await Task.findById(first._id)).completedAt.toISOString(), session.task.completedAt);
    assert.equal((await call("get", "/focus/tasks")).tasks.find(task => task.id === String(first._id))?.completed, true, "Completed tasks remain visible after session review");
    assert((await call("get", "/tasks?bucket=done")).tasks.some(task => task.id === String(first._id)));
    await call("post", "/focus", { ...input, requestId: crypto.randomUUID() }, 409);
    for (const extra of [{ workMinutes: 10, breakMinutes: 0 }, { workMinutes: 15, breakMinutes: 5 }, { workMinutes: 25, breakMinutes: 0 }, { totalBreakMinutes: 5, breakCount: 1 }]) {
      await call("post", "/focus", { taskId: String(pending._id), requestId: crypto.randomUUID(), ...extra }, 400);
    }
    const concurrent = await Promise.all([1, 2].map(() => request(app).post("/api/planner/focus").set("Authorization", bearer(fixture.viewers.normal)).send({ taskId: String(pending._id), workMinutes: 15, breakMinutes: 0, requestId: crypto.randomUUID() })));
    assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
    session = concurrent.find(response => response.status === 201).body.session;
    assert.equal(session.workMinutes, 15); assert.equal(session.breakMinutes, 0); assert.equal(session.remainingMs, 15 * 60000);
    const actions = await Promise.all([1, 2].map(() => request(app).post(`/api/planner/focus/${session.id}`).set("Authorization", bearer(fixture.viewers.normal)).send({ action: "pause", revision: session.revision })));
    assert.deepEqual(actions.map(response => response.status).sort(), [200, 409]);
    session = (await call("get", "/focus")).session;
    session = (await call("post", `/focus/${session.id}`, { action: "end", revision: session.revision })).session;
    session = (await call("post", `/focus/${session.id}`, { action: "review", outcome: "SCHEDULE", revision: session.revision })).session;
    assert.equal(session.task.scheduledStart, null, "Schedule another leaves actual scheduling to the editor");
    await call("post", "/focus", { taskId: String(pending._id), workMinutes: 1440, breakMinutes: 1440, requestId: crypto.randomUUID() }, 400);
    session = (await call("post", "/focus", { taskId: String(pending._id), requestId: crypto.randomUUID() }, 201)).session;
    assert.equal(session.workMinutes, 15); assert.equal(session.breakMinutes, 0); assert.equal(session.remainingMs, 15 * 60000);
    await Task.deleteOne({ _id: pending._id });
    session = (await call("post", `/focus/${session.id}`, { action: "end", revision: session.revision })).session;
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "COMPLETE", revision: session.revision }, 404);
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    assert.equal((await call("get", "/focus")).session, null);
    const historyDay = DateTime.fromMillis(timestamp).setZone("Africa/Cairo").startOf("day");
    const historyCount = await Session.countDocuments({ owner: owner._id, open: false, endedAt: { $gte: historyDay.toJSDate(), $lt: historyDay.plus({ days: 1 }).toJSDate() } });
    assert(historyCount > 0);
    assert.equal((await call("get", "/focus")).recentSessions.length, historyCount, "Today's history is not truncated");
    const legacy = await Session.create({ owner: owner._id, task: noDuration._id, taskTitle: noDuration.title, requestId: crypto.randomUUID(), durationMinutes: 15, remainingMs: 900000, status: "PAUSED" });
    session = (await call("get", "/focus")).session;
    assert.equal(session.workMinutes, 15); assert.equal(session.breakMinutes, 0, "Existing continuous sessions keep their timing");
    session = (await call("post", `/focus/${legacy.id}`, { action: "end", revision: session.revision })).session;
    await call("post", `/focus/${legacy.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    // Simulate a previously saved session from before five-minute settings were required.
    await Session.collection.insertOne({ ...validSession, task: noDuration._id, taskTitle: noDuration.title, requestId: crypto.randomUUID(),
      durationMinutes: 15, remainingMs: 900000, elapsedMs: 0, workMinutes: 10, breakMinutes: 2, status: "PAUSED", open: true, runStartedAt: null, revision: 0, outcome: null });
    session = (await call("get", "/focus")).session;
    session = (await call("post", `/focus/${session.id}`, { action: "resume", revision: session.revision })).session;
    assert.equal(session.breakMinutes, 2, "Existing session settings survive new input restrictions");
    session = (await call("post", `/focus/${session.id}`, { action: "end", revision: session.revision })).session;
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    const ratioTask = await makeTask("Ratio plan", { durationMinutes: 60 });
    const ratioInput = { taskId: String(ratioTask._id), totalBreakMinutes: 10, breakCount: 1, requestId: crypto.randomUUID() };
    for (const extra of [{ totalBreakMinutes: 20 }, { totalBreakMinutes: 6 }, { breakCount: -1 }, { breakCount: 1.5 }, { breakCount: 3 }, { totalBreakMinutes: 55 }, { breakCount: 0 }, { totalBreakMinutes: 0 }, { workMinutes: 25 }]) {
      await call("post", "/focus", { ...ratioInput, ...extra }, 400);
    }
    await call("post", "/focus", { taskId: ratioInput.taskId, totalBreakMinutes: 10, requestId: crypto.randomUUID() }, 400);
    await call("post", "/focus", { taskId: ratioInput.taskId, breakCount: 1, requestId: crypto.randomUUID() }, 400);
    const ratioDocument = { ...validSession, workMinutes: null, breakMinutes: null, totalBreakMinutes: 10, breakCount: 1 };
    await new Session(ratioDocument).validate();
    for (const extra of [{ totalBreakMinutes: 20 }, { breakCount: 3 }, { totalBreakMinutes: 11 }, { breakCount: 0 }, { workMinutes: 25, breakMinutes: 5 }]) {
      await assert.rejects(new Session({ ...ratioDocument, ...extra }).validate(), { name: "ValidationError" });
    }
    session = (await call("post", "/focus", ratioInput, 201)).session;
    assert.equal(session.totalBreakMinutes, 10); assert.equal(session.breakCount, 1); assert.equal(session.remainingMs, 3600000);
    assert.equal((await call("post", "/focus", ratioInput, 201)).session.id, session.id);
    await call("post", "/focus", { ...ratioInput, breakCount: 2 }, 409);
    await call("post", "/focus", { ...ratioInput, totalBreakMinutes: 15 }, 409);
    timestamp += 25 * 60000;
    session = (await call("get", "/focus")).session;
    assert.equal(session.remainingMs, 35 * 60000); assert.equal(session.totalBreakMinutes, 10); assert.equal(session.breakCount, 1);
    session = (await call("post", `/focus/${session.id}`, { action: "pause", revision: session.revision })).session;
    timestamp += 10 * 60000;
    assert.equal((await call("get", "/focus")).session.remainingMs, 35 * 60000);
    session = (await call("post", `/focus/${session.id}`, { action: "resume", revision: session.revision })).session;
    timestamp += 35 * 60000;
    session = (await call("get", "/focus")).session;
    assert.equal(session.status, "REVIEW"); assert.equal(session.elapsedMs, 3600000);
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    session = (await call("post", "/focus", { ...ratioInput, totalBreakMinutes: 0, breakCount: 0, requestId: crypto.randomUUID() }, 201)).session;
    assert.equal(session.totalBreakMinutes, 0); assert.equal(session.breakCount, 0);
    session = (await call("post", `/focus/${session.id}`, { action: "end", revision: session.revision })).session;
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    timestamp = Date.UTC(2026, 11, 8, 22, 30);
    const fullWork = (await call("post", "/focus", { taskId: String(ratioTask._id), breakMinutes: 0, requestId: crypto.randomUUID() }, 201)).session;
    assert.equal(fullWork.workMinutes, 60); assert.equal(fullWork.breakMinutes, 0);
    session = (await call("post", `/focus/${fullWork.id}`, { action: "end", revision: fullWork.revision })).session;
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    const beforePagination = await call("get", "/focus/tasks");
    assert.equal(beforePagination.date, "2026-12-09", "Today uses Cairo rather than UTC");
    await Task.insertMany(Array.from({ length: 51 }, (_, index) => ({ owner: owner._id, title: `Today ${index}`, scheduledDate: "2026-12-09", requestId: crypto.randomUUID() })));
    const secondTaskPage = await call("get", "/focus/tasks?page=2");
    assert.equal(secondTaskPage.total, beforePagination.total + 51);
    assert.equal(secondTaskPage.tasks.length, secondTaskPage.total - 50);
    const historyDate = DateTime.fromISO("2026-12-07", { zone: "Africa/Cairo" }).startOf("day");
    const historicalSession = (title, endedAt, sessionOwner = owner._id) => ({ owner: sessionOwner, task: first._id, taskTitle: title, requestId: crypto.randomUUID(), durationMinutes: 15, workMinutes: 15, breakMinutes: 0, elapsedMs: 900000, remainingMs: 0, status: "FINISHED", open: false, outcome: "LATER", endedAt, createdAt: new Date(endedAt.getTime() - 900000) });
    await Session.insertMany([
      ...Array.from({ length: 51 }, (_, index) => historicalSession(`History ${index}`, historyDate.plus({ minutes: index }).toJSDate())),
      historicalSession("Before day", historyDate.minus({ milliseconds: 1 }).toJSDate()),
      historicalSession("Next day", historyDate.plus({ days: 1 }).toJSDate()),
      historicalSession("Foreign history", historyDate.toJSDate(), fixture.students.s2._id),
    ]);
    const firstHistoryPage = await call("get", "/focus/sessions?date=2026-12-07");
    assert.equal(firstHistoryPage.total, 51); assert.equal(firstHistoryPage.sessions.length, 50);
    assert.equal(firstHistoryPage.sessions[0].taskTitle, "History 50");
    const lastHistoryPage = await call("get", "/focus/sessions?date=2026-12-07&page=2");
    assert.equal(lastHistoryPage.sessions.length, 1); assert.equal(lastHistoryPage.sessions[0].taskTitle, "History 0", "Cairo midnight belongs to the selected day");
    assert.equal((await call("get", "/focus/sessions?date=2026-12-06")).total, 1, "The previous millisecond is on the preceding Cairo day");
    assert.equal((await call("get", "/focus/sessions?date=2026-12-07", null, 200, fixture.viewers.student2)).total, 1, "Session history is private to its owner");
    await call("get", "/focus/sessions?date=2026-12-07", null, 401, null);
    await call("get", "/focus/sessions?date=2026-12-07", null, 403, fixture.viewers.advisor);
    for (const query of ["date=2026-02-30", "date=not-a-date", "page=0", "date=2026-12-10", "unexpected=true"]) await call("get", `/focus/sessions?${query}`, null, 400);
    const historyTarget = firstHistoryPage.sessions[0];
    const unchangedTask = await Task.findById(historyTarget.taskId).lean();
    await call("delete", `/focus/sessions/${historyTarget.id}`, { revision: historyTarget.revision }, 401, null);
    await call("delete", `/focus/sessions/${historyTarget.id}`, { revision: historyTarget.revision }, 403, fixture.viewers.advisor);
    await call("delete", `/focus/sessions/${historyTarget.id}`, { revision: historyTarget.revision }, 404, fixture.viewers.student2);
    await call("delete", "/focus/sessions/not-an-id", { revision: 0 }, 400);
    await call("delete", `/focus/sessions/${historyTarget.id}`, {}, 400);
    await call("delete", `/focus/sessions/${historyTarget.id}`, { revision: historyTarget.revision + 1 }, 409);
    const protectedSession = await Session.create({ owner: owner._id, task: first._id, taskTitle: "Protected active session", requestId: crypto.randomUUID(), durationMinutes: 15, workMinutes: 15, breakMinutes: 0, elapsedMs: 0, remainingMs: 900000, status: "PAUSED", open: true });
    await call("delete", `/focus/sessions/${protectedSession.id}`, { revision: 0 }, 409);
    await call("delete", `/focus/sessions/${historyTarget.id}`, { revision: historyTarget.revision });
    assert.equal((await call("get", "/focus")).session.id, protectedSession.id, "Deleting history leaves the active timer intact");
    assert.equal((await call("get", "/focus/sessions?date=2026-12-07")).total, 50);
    assert.equal((await call("get", "/focus/sessions?date=2026-12-07&page=2")).sessions.length, 0, "Deleting the final extra-page record updates pagination");
    await call("delete", `/focus/sessions/${historyTarget.id}`, { revision: historyTarget.revision }, 404);
    const raceTarget = firstHistoryPage.sessions[1];
    const raced = await Promise.all([1, 2].map(() => request(app).delete(`/api/planner/focus/sessions/${raceTarget.id}`).set("Authorization", bearer(fixture.viewers.normal)).send({ revision: raceTarget.revision })));
    assert.equal(raced.filter(response => response.status === 200).length, 1, "A session is deleted only once");
    assert(raced.every(response => [200, 404, 409].includes(response.status)));
    assert.deepEqual(await Task.findById(historyTarget.taskId).lean(), unchangedTask, "Deleting a session does not modify its task");
    session = (await call("post", `/focus/${protectedSession.id}`, { action: "end", revision: 0 })).session;
    await call("delete", `/focus/sessions/${session.id}`, { revision: session.revision }, 409, fixture.viewers.normal);
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    const taskSessionTotal = await Session.countDocuments({ owner: owner._id, task: first._id });
    const taskSessionPage = await call("get", `/tasks/${first._id}/sessions`);
    assert.equal(taskSessionPage.total, taskSessionTotal, "Task history includes all dates and excludes other owners");
    assert.equal(taskSessionPage.sessions.length, 50);
    assert(taskSessionPage.sessions.every(item => item.taskId === String(first._id) && item.task.id === String(first._id)));
    const otherTaskSessionPage = await call("get", `/tasks/${first._id}/sessions?page=2`);
    assert.equal(otherTaskSessionPage.sessions.length, taskSessionTotal - 50);
    assert.equal(new Set([...taskSessionPage.sessions, ...otherTaskSessionPage.sessions].map(item => item.id)).size, taskSessionTotal);
    assert.deepEqual((await call("get", `/tasks/${first._id}/sessions`)).sessions.map(item => item.id), taskSessionPage.sessions.map(item => item.id), "Task-session pagination has stable ordering");
    await call("get", `/tasks/${first._id}/sessions`, null, 401, null);
    await call("get", `/tasks/${first._id}/sessions`, null, 403, fixture.viewers.advisor);
    await call("get", `/tasks/${first._id}/sessions`, null, 404, fixture.viewers.student2);
    await call("get", `/tasks/${foreign._id}/sessions`, null, 404);
    await call("get", "/tasks/not-an-id/sessions", null, 400);
    await call("get", `/tasks/${first._id}/sessions?page=0`, null, 400);
    await call("get", `/tasks/${first._id}/sessions?date=2026-12-07`, null, 400);
    assert.equal((await call("get", `/tasks/${unrelated._id}/sessions`)).total, 0);
    const detailSession = await Session.create({ ...historicalSession("Task detail session", historyDate.toJSDate()), task: unrelated._id });
    const unchangedDetailTask = await Task.findById(unrelated._id).lean();
    assert.equal((await call("get", `/tasks/${unrelated._id}/sessions`)).total, 1);
    await call("delete", `/focus/sessions/${detailSession._id}`, { revision: detailSession.revision });
    assert.equal((await call("get", `/tasks/${unrelated._id}/sessions`)).total, 0);
    assert.deepEqual(await Task.findById(unrelated._id).lean(), unchangedDetailTask, "Deleting a session from task details leaves the task unchanged");
    console.log("PASS task-specific sessions, all dates, active/paused states, stable pagination, ownership, validation and deletion");
    for (let attempt = 0; attempt < 3; attempt++) {
      const racedTask = await makeTask(`Start-complete race ${attempt}`, { durationMinutes: 15 });
      const [startResult, completeResult] = await Promise.all([
        request(app).post("/api/planner/focus").set("Authorization", bearer(fixture.viewers.normal)).send({ taskId: String(racedTask._id), requestId: crypto.randomUUID() }),
        request(app).patch(`/api/planner/tasks/${racedTask._id}`).set("Authorization", bearer(fixture.viewers.normal)).send({ completed: true, revision: racedTask.revision }),
      ]);
      assert([201, 409].includes(startResult.status));
      assert.equal(completeResult.status, startResult.status === 201 ? 409 : 200);
      const storedTask = await Task.findById(racedTask._id);
      const openSession = await Session.findOne({ owner: owner._id, task: racedTask._id, open: true });
      assert(!(storedTask.completed && openSession), "Concurrent start and completion cannot leave a done task with a running session");
      if (openSession) {
        assert.equal(completeResult.body.code, "FOCUS_SESSION_ACTIVE");
        const ended = (await call("post", `/focus/${openSession._id}`, { action: "end", revision: openSession.revision })).session;
        await call("post", `/focus/${ended.id}`, { action: "review", outcome: "LATER", revision: ended.revision });
      }
    }
    console.log("PASS active/paused task completion guard, completion after ending, unrelated tasks and concurrent focus starts");
    console.log("PASS owner-only session deletion, revision validation, active/review protection, duplicate deletes, pagination and unchanged tasks");
    console.log("PASS private session history, Cairo date boundaries, stable pagination, invalid dates and future dates");
    console.log("PASS persistent focus lifecycle, accurate pause/resume, expiry without completion, review outcomes, Plan synchronization, ownership, validation, duplicate starts, stale/concurrent actions, deleted tasks and paginated Cairo-today selection");
    if (process.argv.includes("--ui")) {
      Settings.now = previousNow;
      let uiTimeOffset = 0;
      const uiStartedAt = previousNow();
      const uiNoon = DateTime.fromMillis(uiStartedAt).setZone("Africa/Cairo").startOf("day").plus({ hours: 12 }).toMillis();
      // Keep session advances on the fixture day even when tests run near midnight.
      Settings.now = () => uiNoon + (previousNow() - uiStartedAt) + uiTimeOffset;
      // Only this disposable test app exposes clock control; no production route is added.
      app.post("/__test/advance", (req, res) => { uiTimeOffset += req.body.milliseconds; res.json({ ok: true }); });
      await Task.deleteMany({ owner: owner._id });
      await Session.deleteMany({ owner: owner._id });
      const day = DateTime.now().setZone("Africa/Cairo").toISODate();
      const studyCategory = await Category.create({ owner: owner._id, name: "Study", color: "#c7e7df" });
      await makeTask("Revise algorithms", { ...timed(day, "08:00"), category: studyCategory._id });
      const readingTask = await makeTask("Read chapter four", { scheduledDate: day });
      const previousDay = DateTime.now().setZone("Africa/Cairo").minus({ days: 1 }).startOf("day").plus({ hours: 12 }).toJSDate();
      await Session.create({ ...historicalSession("Yesterday's reading session", previousDay), task: readingTask._id });
      await makeTask("Task without duration", { scheduledDate: day });
      await makeTask("Write lab report", { durationMinutes: 30 });
      const path = require("node:path"), { spawn } = require("node:child_process");
      const server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
      try { await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["testSuitePlannerFocus.mjs"], { cwd: path.resolve(__dirname, "../../../client"), stdio: "inherit", env: { ...process.env, PLANNER_FOCUS_API: `http://127.0.0.1:${server.address().port}`, PLANNER_FOCUS_TOKEN: bearer(fixture.viewers.normal) } });
        child.on("error", reject); child.on("exit", code => code === 0 ? resolve() : reject(new Error(`Focus UI tests exited with ${code}`)));
      }); } finally { await new Promise(resolve => server.close(resolve)); }
    }
  } finally { Settings.now = previousNow; await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
