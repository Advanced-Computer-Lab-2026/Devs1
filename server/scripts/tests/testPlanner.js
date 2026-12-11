// All writes use a disposable local MongoDB replica set, never the shared database.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");
const { DateTime } = require("luxon");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const Task = require("../../src/models/PlannerTask");
const Category = require("../../src/models/PlannerCategory");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const { expandClasses } = require("../../src/services/plannerService");
const { buildCalendarEvents } = require("../../src/services/calendarEvents");

(async () => {
  await startDb();
  try {
    const fixture = await seed({ scheduleStatus: "PROCESSED" });
    await Promise.all([Task.syncIndexes(), Category.syncIndexes()]);
    const app = buildApp();
    const normal = fixture.viewers.normal;
    const owner = await Student.findOne({ user: normal.id });
    await Student.updateOne({ _id: fixture.students.s2._id }, { $set: { studentType: "NORMAL" } }, { runValidators: true });
    const other = fixture.viewers.student2;
    const call = (method, url, body, viewer = normal) => {
      let req = request(app)[method](`/api/planner${url}`);
      if (viewer) req = req.set("Authorization", bearer(viewer));
      return body === undefined ? req : req.send(body);
    };
    const checked = async (promise, status) => {
      const response = await promise;
      assert.equal(response.status, status, JSON.stringify(response.body));
      return response.body;
    };
    await checked(call("get", "/tasks", undefined, null), 401);
    await checked(call("get", "/tasks", undefined, fixture.viewers.student1), 200);
    for (const viewer of [fixture.viewers.advisor, fixture.viewers.coordinator, fixture.viewers.admin]) await checked(call("get", "/tasks", undefined, viewer), 403);
    assert.deepEqual((await checked(call("get", "/tasks"), 200)).counts, { pending: 0, todo: 0, done: 0 });
    let category = (await checked(call("post", "/categories", { name: "Study", color: "#087f8c" }), 201)).category;
    const foreignCategory = (await checked(call("post", "/categories", { name: "Other", color: "#334455" }, other), 201)).category;
    await checked(call("post", "/categories", { name: "study", color: "#112233" }), 409);
    const input = { title: "Revise algorithms", description: "Trees and graphs", dueDate: "2026-12-10", category: category._id, durationMinutes: 60, requestId: crypto.randomUUID() };
    let task = (await checked(call("post", "/tasks", input), 201)).task;
    assert.equal(task.bucket, "pending");
    assert.equal(task.completedAt, null);
    assert.equal((await checked(call("post", "/tasks", input), 201)).task.id, task.id);
    assert.equal(await Task.countDocuments({ owner: owner._id }), 1);
    for (const patch of [{ durationMinutes: 0 }, { durationMinutes: 17 }, { dueDate: "2026-02-30" }, { completed: "true" }, { completedAt: "2026-01-01T00:00:00Z" }, { owner: String(owner._id) }, { scheduledStart: "2026-12-01T09:00:00" }, { category: foreignCategory._id }]) {
      await checked(call("patch", `/tasks/${task.id}`, { ...patch, revision: task.revision }), 400);
    }
    for (const query of ["owner=x", "bucket=bad", "category[$ne]=x", "page=0", "search=" + "x".repeat(161)]) await checked(call("get", `/tasks?${query}`), 400);
    await checked(call("patch", "/tasks/not-an-id", { title: "x", revision: 0 }), 400);
    await checked(call("patch", `/tasks/${task.id}`, { title: "Stolen", revision: task.revision }, other), 404);
    await checked(call("delete", `/categories/${category._id}`, { revision: category.revision }, other), 404);
    await checked(call("patch", `/categories/${category._id}`, { name: "Stolen", color: "#111111", revision: 0 }, other), 404);
    const scheduleTime = "2026-12-01T08:00:00.000Z";
    task = (await checked(call("patch", `/tasks/${task.id}`, { scheduledStart: scheduleTime, revision: task.revision }), 200)).task;
    assert.equal(task.bucket, "todo");
    await checked(call("patch", `/tasks/${task.id}`, { title: "Stale", revision: task.revision - 1 }), 409);
    let events = await checked(call("get", "/events?start=2026-12-01T00:00:00Z&end=2026-12-03T00:00:00Z"), 200);
    assert.equal(events.events.find(event => event.id === task.id).start, scheduleTime);
    assert(events.classMessage, "Unavailable classes do not block personal tasks");
    assert.equal((await checked(call("get", "/events?start=2026-12-01T00:00:00Z&end=2026-12-03T00:00:00Z", undefined, other), 200)).events.filter(event => event.extendedProps.kind === "task").length, 0);
    task = (await checked(call("patch", `/tasks/${task.id}`, { durationMinutes: 90, revision: task.revision }), 200)).task;
    task = (await checked(call("patch", `/tasks/${task.id}`, { completed: true, revision: task.revision }), 200)).task;
    assert.equal(task.bucket, "done");
    const firstCompletedAt = task.completedAt;
    assert(Number.isFinite(Date.parse(firstCompletedAt)));
    assert.equal((await Task.findById(task.id)).completedAt.toISOString(), firstCompletedAt);
    events = await checked(call("get", "/events?start=2026-12-01T00:00:00Z&end=2026-12-03T00:00:00Z"), 200);
    assert.equal(events.events.find(event => event.id === task.id).editable, false);
    await checked(call("patch", `/tasks/${task.id}`, { scheduledStart: null, revision: task.revision }), 409);
    for (const patch of [{ scheduledDate: "2026-12-02" }, { scheduledTime: "11:30" }, { durationMinutes: 45 }, { scheduledDate: null }, { scheduledTime: null }, { scheduledDate: task.scheduledDate, scheduledTime: task.scheduledTime, durationMinutes: 45, completed: true }]) {
      await checked(call("patch", `/tasks/${task.id}`, { ...patch, revision: task.revision }), 409);
    }
    const lockedTask = await Task.findById(task.id);
    assert.equal(lockedTask.revision, task.revision, "Rejected schedule edits do not mutate a done task");
    assert.equal(lockedTask.completedAt.toISOString(), firstCompletedAt);
    task = (await checked(call("patch", `/tasks/${task.id}`, { title: "Completed revision", scheduledStart: scheduleTime, durationMinutes: 90, revision: task.revision }), 200)).task;
    assert.equal(task.completedAt, firstCompletedAt, "Editing done tasks preserves their completion time");
    task = (await checked(call("patch", `/tasks/${task.id}`, { completed: false, scheduledStart: null, revision: task.revision }), 200)).task;
    assert.equal(task.bucket, "pending");
    assert.equal(task.completedAt, null, "Reopening clears the completion time");
    task = (await checked(call("patch", `/tasks/${task.id}`, { completed: true, revision: task.revision }), 200)).task;
    assert.equal(task.bucket, "done", "Unscheduled tasks can be completed");
    assert(Date.parse(task.completedAt) > Date.parse(firstCompletedAt), "Completing a reopened task records a new time");
    assert.equal((await checked(call("get", "/tasks?bucket=done&search=Completed&category=" + category._id), 200)).total, 1);
    category = (await checked(call("patch", `/categories/${category._id}`, { name: "University", color: "#8844aa", revision: category.revision }), 200)).category;
    await checked(call("delete", `/categories/${category._id}`, { revision: category.revision - 1 }), 409);
    await checked(call("delete", `/categories/${category._id}`, { revision: category.revision }), 200);
    task = (await checked(call("get", "/tasks?bucket=done&category=none"), 200)).tasks[0];
    assert.equal(task.category, null);
    await checked(call("post", "/tasks", { ...input, requestId: crypto.randomUUID() }), 400);
    await checked(call("delete", `/tasks/${task.id}`, { revision: task.revision - 1 }), 409);
    await checked(call("delete", `/tasks/${task.id}`, { revision: task.revision }), 200);
    assert.equal(await Task.countDocuments({ owner: owner._id }), 0);
    for (const timing of [
      { scheduledDate: null, scheduledTime: null, durationMinutes: null },
      { scheduledDate: "2026-12-01", scheduledTime: null, durationMinutes: null },
      { scheduledDate: null, scheduledTime: "10:15", durationMinutes: null },
      { scheduledDate: "2026-12-01", scheduledTime: "10:15", durationMinutes: null },
    ]) {
      let optional = (await checked(call("post", "/tasks", { title: "Optional completed task", completed: true, ...timing, requestId: crypto.randomUUID() }), 201)).task;
      assert.equal(optional.bucket, "done");
      assert(Number.isFinite(Date.parse(optional.completedAt)), "Tasks created as done record a completion time");
      for (const key of Object.keys(timing)) assert.equal(optional[key], timing[key]);
      const stored = await Task.findById(optional.id).lean();
      assert.equal(stored.durationMinutes, null, "N/A is persisted as null");
      events = await checked(call("get", "/events?start=2026-12-01T00:00:00Z&end=2026-12-03T00:00:00Z"), 200);
      assert(!events.events.some(event => event.id === optional.id), "A completed task with N/A duration has no fabricated calendar block");
      await checked(call("patch", `/tasks/${optional.id}`, { scheduledDate: "2026-12-02", scheduledTime: "11:30", durationMinutes: 45, revision: optional.revision }), 409);
      const originalCompletedAt = optional.completedAt;
      optional = (await checked(call("patch", `/tasks/${optional.id}`, { title: "Updated done task", description: "Corrected description", revision: optional.revision }), 200)).task;
      assert.equal(optional.completed, true, "Done-task metadata remains editable");
      assert.equal(optional.completedAt, originalCompletedAt);
      optional = (await checked(call("patch", `/tasks/${optional.id}`, { completed: false, scheduledDate: "2026-12-02", scheduledTime: "11:30", durationMinutes: 45, revision: optional.revision }), 200)).task;
      assert.equal(optional.completed, false, "Reopening enables schedule changes");
      assert.equal(optional.completedAt, null);
      assert.equal(optional.scheduledStart, "2026-12-02T09:30:00.000Z");
      await checked(call("delete", `/tasks/${optional.id}`, { revision: optional.revision }), 200);
    }
    const pastCompletion = DateTime.now().minus({ days: 1 }).toUTC().toISO();
    const completedInput = { title: "Recorded past work", completed: true, completedAt: pastCompletion, requestId: crypto.randomUUID() };
    let recorded = (await checked(call("post", "/tasks", completedInput), 201)).task;
    assert.equal(recorded.completedAt, pastCompletion, "New done tasks accept their actual completion time");
    assert.equal((await Task.findById(recorded.id)).completedAt.toISOString(), pastCompletion);
    assert.equal((await checked(call("post", "/tasks", completedInput), 201)).task.completedAt, pastCompletion, "Duplicate creates preserve completion time");
    const correctedCompletion = DateTime.now().minus({ days: 2 }).toUTC().toISO();
    await checked(call("patch", `/tasks/${recorded.id}`, { completedAt: correctedCompletion, revision: recorded.revision }, other), 404);
    recorded = (await checked(call("patch", `/tasks/${recorded.id}`, { completedAt: correctedCompletion, revision: recorded.revision }), 200)).task;
    assert.equal(recorded.completedAt, correctedCompletion, "Done tasks allow correcting completion time");
    assert.equal((await Task.findById(recorded.id)).completedAt.toISOString(), correctedCompletion);
    await checked(call("patch", `/tasks/${recorded.id}`, { completedAt: pastCompletion, revision: recorded.revision - 1 }), 409);
    recorded = (await checked(call("patch", `/tasks/${recorded.id}`, { title: "Corrected past work", revision: recorded.revision }), 200)).task;
    assert.equal(recorded.completedAt, correctedCompletion, "Other edits preserve the exact completion timestamp");
    for (const completedAt of [DateTime.now().plus({ hours: 1 }).toUTC().toISO(), "invalid", null]) {
      await checked(call("patch", `/tasks/${recorded.id}`, { completedAt, revision: recorded.revision }), 400);
    }
    await checked(call("patch", `/tasks/${recorded.id}`, { completed: false, completedAt: pastCompletion, revision: recorded.revision }), 400);
    // Reproduce an older done task whose original completion time was never stored.
    const legacy = await Task.findById(recorded.id);
    await Task.collection.updateOne({ _id: legacy._id }, { $unset: { completedAt: "" } });
    recorded = (await checked(call("patch", `/tasks/${recorded.id}`, { description: "Legacy task", revision: recorded.revision }), 200)).task;
    assert.equal(recorded.completedAt, null, "Editing legacy task details does not invent completion time");
    recorded = (await checked(call("patch", `/tasks/${recorded.id}`, { completedAt: correctedCompletion, revision: recorded.revision }), 200)).task;
    assert.equal(recorded.completedAt, correctedCompletion, "Legacy done tasks can record their completion time");
    for (const extra of [{ completedAt: DateTime.now().plus({ hours: 1 }).toUTC().toISO() }, { completedAt: "invalid" }, { completedAt: null }, { completedAt: "2026-02-30T10:00:00Z" }, { completedAt: "2026-12-01T10:00" }, { completed: false }]) {
      await checked(call("post", "/tasks", { ...completedInput, ...extra, requestId: crypto.randomUUID() }), 400);
    }
    await checked(call("post", "/tasks", { title: "Not done", completedAt: pastCompletion, requestId: crypto.randomUUID() }), 400);
    await assert.rejects(new Task({ owner: owner._id, title: "Future completion", completed: true, completedAt: DateTime.now().plus({ hours: 1 }).toJSDate(), requestId: crypto.randomUUID() }).validate(), { name: "ValidationError" });
    await checked(call("delete", `/tasks/${recorded.id}`, { revision: recorded.revision }), 200);
    console.log("PASS custom completion dates, done-task corrections, legacy tasks, persistence, ownership, stale revisions and future/invalid rejection");
    for (const durationMinutes of [null, 60]) {
      let pending = (await checked(call("post", "/tasks", { title: "Dated pending task", scheduledDate: "2026-12-01", scheduledTime: null, durationMinutes, requestId: crypto.randomUUID() }), 201)).task;
      assert.equal(pending.bucket, "pending");
      assert.equal(pending.scheduledStart, null);
      assert.equal((await Task.findById(pending.id).lean()).scheduledDate, "2026-12-01");
      assert((await checked(call("get", "/tasks?bucket=pending"), 200)).tasks.some(task => task.id === pending.id));
      events = await checked(call("get", "/events?start=2026-12-01T00:00:00Z&end=2026-12-03T00:00:00Z"), 200);
      assert(!events.events.some(event => event.id === pending.id), "Date-only pending tasks have no calendar block");
      pending = (await checked(call("patch", `/tasks/${pending.id}`, { scheduledDate: "2026-12-02", revision: pending.revision }), 200)).task;
      assert.equal(pending.scheduledDate, "2026-12-02");
      assert.equal(pending.bucket, "pending");
      await checked(call("patch", `/tasks/${pending.id}`, { scheduledDate: "2026-02-30", revision: pending.revision }), 400);
      pending = (await checked(call("patch", `/tasks/${pending.id}`, { scheduledDate: null, revision: pending.revision }), 200)).task;
      assert.equal(pending.scheduledDate, null);
      assert.equal(pending.bucket, "pending");
      await checked(call("delete", `/tasks/${pending.id}`, { revision: pending.revision }), 200);
    }
    for (const timing of [
      { scheduledDate: null, scheduledTime: "10:15", durationMinutes: 60 },
      { scheduledDate: "2026-12-01", scheduledTime: "10:15", durationMinutes: null },
      { scheduledDate: "2026-02-30", scheduledTime: "10:15" },
      { scheduledDate: "2026-12-01", scheduledTime: "10:07" },
      { scheduledDate: "2026-04-24", scheduledTime: "00:15" },
      { scheduledDate: "2026-12-01", scheduledTime: "10:15", scheduledStart: scheduleTime },
    ]) await checked(call("post", "/tasks", { title: "Invalid timing", ...timing, requestId: crypto.randomUUID() }), 400);
    let noDuration = (await checked(call("post", "/tasks", { title: "Pending without duration", durationMinutes: null, requestId: crypto.randomUUID() }), 201)).task;
    await checked(call("patch", `/tasks/${noDuration.id}`, { scheduledStart: scheduleTime, revision: noDuration.revision }), 400);
    noDuration = (await checked(call("patch", `/tasks/${noDuration.id}`, { scheduledStart: scheduleTime, durationMinutes: 60, revision: noDuration.revision }), 200)).task;
    assert.equal(noDuration.bucket, "todo");
    await checked(call("delete", `/tasks/${noDuration.id}`, { revision: noDuration.revision }), 200);
    await assert.rejects(new Task({ owner: owner._id, title: "Invalid schedule", scheduledStart: scheduleTime, durationMinutes: null, requestId: crypto.randomUUID() }).validate(), { name: "ValidationError" });
    await assert.rejects(new Task({ owner: owner._id, title: "Mismatched schedule", completed: true, scheduledDate: "2026-12-02", scheduledTime: "10:15", scheduledStart: scheduleTime, requestId: crypto.randomUUID() }).validate(), { name: "ValidationError" });
    console.log("PASS done-task schedule locks, editable metadata, reopening, optional completed date/time, N/A duration persistence and required active scheduling");
    const duplicate = { title: "Simultaneous creation", requestId: crypto.randomUUID() };
    const creations = await Promise.all(Array.from({ length: 3 }, () => checked(call("post", "/tasks", duplicate), 201)));
    const [created] = creations;
    assert(creations.every(result => result.task.id === created.task.id), "Concurrent retries return the same task ID");
    assert.equal(await Task.countDocuments({ owner: owner._id, requestId: duplicate.requestId }), 1);
    const independent = (await checked(call("post", "/tasks", duplicate, other), 201)).task;
    assert.notEqual(independent.id, created.task.id, "Two students can use the same request ID independently");
    assert.equal(await Task.countDocuments({ requestId: duplicate.requestId }), 2);
    await checked(call("delete", `/tasks/${created.task.id}`, { revision: created.task.revision }), 200);
    assert(await Task.exists({ _id: independent.id }), "Deleting one student's task leaves the other student's task intact");
    await checked(call("delete", `/tasks/${independent.id}`, { revision: independent.revision }, other), 200);
    console.log("PASS concurrent task creation is idempotent per student and isolated across students");

    const concurrent = (await checked(call("post", "/tasks", { title: "Concurrent task", requestId: crypto.randomUUID() }), 201)).task;
    assert.equal(concurrent.durationMinutes, null, "New task duration defaults to N/A");
    assert.equal(concurrent.scheduledTime, null, "New task time defaults to N/A");
    const writes = await Promise.all(["First edit", "Second edit"].map(title => call("patch", `/tasks/${concurrent.id}`, { title, revision: concurrent.revision })));
    assert.deepEqual(writes.map(response => response.status).sort(), [200, 409]);
    const deletingCategory = (await checked(call("post", "/categories", { name: "Temporary", color: "#123456" }), 201)).category;
    const raced = await Promise.all([
      call("post", "/tasks", { title: "Assignment race", category: deletingCategory._id, requestId: crypto.randomUUID() }),
      call("delete", `/categories/${deletingCategory._id}`, { revision: 0 }),
    ]);
    assert.equal(raced[1].status, 200);
    assert([201, 400].includes(raced[0].status));
    assert.equal(await Task.countDocuments({ owner: owner._id, category: deletingCategory._id }), 0);
    await Task.insertMany(Array.from({ length: 51 }, (_, index) => ({ owner: owner._id, title: `Page task ${index}`, requestId: crypto.randomUUID() })));
    const secondPage = await checked(call("get", "/tasks?search=Page%20task&page=2"), 200);
    assert.equal(secondPage.tasks.length, 1);
    assert.equal(secondPage.total, 51);
    assert.equal(secondPage.counts.pending, 51);
    assert.equal((await checked(call("get", "/tasks?search=%2E%2A"), 200)).total, 0, "Search input is literal, not a regular expression");
    const invalid = new Task({ owner: owner._id, title: "Invalid", durationMinutes: 1, requestId: crypto.randomUUID(), dueDate: "2026-02-30" });
    await assert.rejects(invalid.validate(), { name: "ValidationError" });
    await assert.rejects(new Category({ owner: owner._id, name: "Bad", color: "red" }).validate(), { name: "ValidationError" });
    console.log("PASS student-only auth, ownership, CRUD, idempotency, categories, validation, bucket transitions, concurrent/stale writes, pagination and persistence");

    const series = buildCalendarEvents({ scheduleId: "test", courses: [], weeklyActivities: [{ courseId: "c1", courseCode: "CSEN 1", courseName: "Algorithms", day: "SUNDAY", type: "LECTURE", groupNumber: 1, room: "H1", frequency: "WEEKLY", startTime: "09:00", endTime: "10:00" }] }, { teachingStartDate: "2026-04-01", teachingEndDate: "2026-05-15" }, [], normal.id);
    const occurrences = expandClasses(series, Date.parse("2026-04-01"), Date.parse("2026-06-01"));
    assert(occurrences.some(event => event.start.endsWith("+02:00")));
    assert(occurrences.some(event => event.start.endsWith("+03:00")));
    assert(occurrences.every(event => DateTime.fromISO(event.start, { zone: "Africa/Cairo" }).hour === 9));
    const biweekly = new Map([...series].map(([key, event]) => [key, { ...event, recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3"] }]));
    assert.equal(expandClasses(biweekly, Date.parse("2026-04-01"), Date.parse("2026-06-01")).length, 3);
    for (const query of ["start=bad&end=bad", "start=2026-12-03T00:00:00Z&end=2026-12-01T00:00:00Z", "start=2026-01-01T00:00:00Z&end=2026-12-01T00:00:00Z"]) await checked(call("get", `/events?${query}`), 400);
    // Read existing schedule data through the real service without mutating its behavior.
    await Schedule.updateOne({ _id: fixture.schedules.sch2._id }, { $set: { scheduleType: "STANDARD" } });
    events = await checked(call("get", `/events?start=${encodeURIComponent(new Date(fixture.term.teachingStartDate).toISOString())}&end=${encodeURIComponent(new Date(new Date(fixture.term.teachingStartDate).getTime() + 14 * 86400000).toISOString())}`, undefined, other), 200);
    assert(events.events.some(event => event.extendedProps.kind === "class"), JSON.stringify(events));
    assert(events.events.every(event => event.editable === false));
    const teachingDates = {
      start: DateTime.fromJSDate(fixture.term.teachingStartDate, { zone: "Africa/Cairo" }).toISODate(),
      end: DateTime.fromJSDate(fixture.term.teachingEndDate, { zone: "Africa/Cairo" }).toISODate(),
    };
    assert.deepEqual(events.classTeachingDates, teachingDates);
    for (const offset of [-30, 150]) {
      const start = DateTime.fromJSDate(fixture.term.teachingStartDate).plus({ days: offset });
      const outside = await checked(call("get", `/events?start=${encodeURIComponent(start.toISO())}&end=${encodeURIComponent(start.plus({ days: 7 }).toISO())}`, undefined, other), 200);
      assert.deepEqual(outside.classTeachingDates, teachingDates, "Teaching dates remain discoverable outside the term");
      assert.equal(outside.classMessage, "", "A period outside teaching dates is not a class-loading error");
      assert.equal(outside.events.filter(event => event.extendedProps.kind === "class").length, 0);
    }
    const classId = events.events.find(event => event.extendedProps.kind === "class").id;
    await checked(call("patch", `/tasks/${classId}`, { title: "Changed class", revision: 0 }, other), 400);
    await checked(call("delete", `/tasks/${classId}`, { revision: 0 }, other), 400);
    console.log("PASS bounded class events, read-only schedule integration, weekly/biweekly recurrence and Cairo daylight-saving time");
  } finally { await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
