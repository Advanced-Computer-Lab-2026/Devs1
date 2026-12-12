// Uses a disposable local replica set, never the configured shared database.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");
const { DateTime } = require("luxon");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const { exportData } = require("../../src/services/plannerPdfService");

(async () => {
  await startDb();
  try {
    const fixture = await seed({ scheduleStatus: "PROCESSED" }), app = buildApp();
    const advising = fixture.viewers.student1, other = fixture.viewers.student2, normal = fixture.viewers.normal;
    const call = async (method, url, body, expected = 200, viewer = advising) => {
      let req = request(app)[method](`/api/planner${url}`);
      if (viewer) req = req.set("Authorization", bearer(viewer));
      if (body !== undefined) req = req.send(body);
      const response = await req;
      assert.equal(response.status, expected, JSON.stringify(response.body));
      return response;
    };
    const day = DateTime.fromJSDate(fixture.term.teachingStartDate, { zone: "Africa/Cairo" }).plus({ days: 7 }).startOf("day");
    const date = day.toISODate();
    const category = (await call("post", "/categories", { name: "Advising study", color: "#1c6570" }, 201)).body.category;
    const secondCategory = (await call("post", "/categories", { name: "Assignments", color: "#7050a0" }, 201)).body.category;
    let task = (await call("post", "/tasks", { title: "Advising private study", category: category._id, durationMinutes: 60, scheduledStart: day.set({ hour: 10 }).toISO(), requestId: crypto.randomUUID() }, 201)).body.task;
    const secondTask = (await call("post", "/tasks", { title: "Advising assignment", category: secondCategory._id, scheduledDate: date, durationMinutes: 30, requestId: crypto.randomUUID() }, 201)).body.task;
    const foreign = (await call("post", "/tasks", { title: "Other advising private task", durationMinutes: 60, scheduledDate: date, requestId: crypto.randomUUID() }, 201, other)).body.task;
    await call("post", "/tasks", { title: "Normal private task", scheduledDate: date, requestId: crypto.randomUUID() }, 201, normal);
    const tasks = (await call("get", "/tasks?bucket=todo")).body.tasks;
    assert.deepEqual(tasks.map(item => item.id), [task.id]);
    const selected = new URLSearchParams({ bucket: "pending" });
    selected.append("categories", category._id); selected.append("categories", secondCategory._id);
    assert.deepEqual((await call("get", `/tasks?${selected}`)).body.tasks.map(item => item.id), [secondTask.id]);
    assert.equal((await call("get", "/categories", undefined, 200, other)).body.categories.length, 0);
    await call("patch", `/tasks/${foreign.id}`, { title: "Stolen", revision: foreign.revision }, 404);
    await call("delete", `/tasks/${foreign.id}`, { revision: foreign.revision }, 404);
    await call("get", `/tasks/${foreign.id}/sessions`, undefined, 404);
    await call("patch", `/categories/${category._id}`, { name: "Stolen", color: "#000000", revision: category.revision }, 404, other);
    await call("post", "/tasks", { title: "Foreign category", category: category._id, requestId: crypto.randomUUID() }, 400, other);
    let session = (await call("post", "/focus", { taskId: task.id, requestId: crypto.randomUUID() }, 201)).body.session;
    assert.equal(session.status, "RUNNING");
    assert.equal((await call("get", "/focus", undefined, 200, other)).body.session, null);
    await call("post", `/focus/${session.id}`, { action: "pause", revision: session.revision }, 404, other);
    session = (await call("post", `/focus/${session.id}`, { action: "pause", revision: session.revision })).body.session;
    assert.equal(session.status, "PAUSED");
    session = (await call("post", `/focus/${session.id}`, { action: "end", revision: session.revision })).body.session;
    await call("post", `/focus/${session.id}`, { action: "review", outcome: "LATER", revision: session.revision });
    task = (await call("patch", `/tasks/${task.id}`, { title: "Advising private study updated", revision: task.revision })).body.task;
    const owner = fixture.students.s1._id;
    const calendar = await exportData(owner, advising, "plan", { date, view: "weekly" });
    assert(calendar.events.some(event => event.extendedProps.kind === "class" && event.editable === false));
    assert(calendar.events.some(event => event.id === task.id));
    assert(!calendar.events.some(event => event.title.includes("Other advising") || event.title.includes("Normal private")));
    const filtered = await exportData(owner, advising, "plan", { date, view: "weekly", filters: { categories: [secondCategory._id] } });
    assert(filtered.events.every(event => event.extendedProps.kind === "class"), "Class events survive advising task filters");
    const worksheet = await exportData(owner, advising, "focus", { date });
    assert.deepEqual(worksheet.tasks.map(item => item.id), [task.id, secondTask.id]);
    for (const kind of ["plan", "focus"]) {
      const pdf = await call("post", `/exports/${kind}/pdf`, { date, ...(kind === "plan" ? { view: "weekly" } : {}) });
      assert.match(pdf.headers["content-type"], /application\/pdf/);
      assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
    }
    await Schedule.updateOne({ _id: fixture.schedules.sch1._id }, { $set: { status: "READY_FOR_STUDENT_REVIEW" } }, { runValidators: true });
    const awaitingProcessing = await exportData(owner, advising, "plan", { date, view: "weekly" });
    assert(awaitingProcessing.warning);
    assert(awaitingProcessing.events.some(event => event.id === task.id));
    assert(awaitingProcessing.events.every(event => event.extendedProps.kind === "task"), "Only processed official classes appear in Planner");
    await call("get", "/tasks", undefined, 401, null);
    for (const viewer of [fixture.viewers.advisor, fixture.viewers.otherAdvisor, fixture.viewers.coordinator, fixture.viewers.admin]) {
      await call("get", "/tasks", undefined, 403, viewer);
      await call("get", "/focus", undefined, 403, viewer);
      await call("post", "/exports/focus/pdf", { date }, 403, viewer);
    }
    assert.equal((await Student.findById(owner)).studentType, "ADVISING", "Enabling Planner never converts the student type");
    console.log("PASS advising task/category CRUD, multi-category filters, Focus lifecycle, processed read-only classes, Plan/Focus PDFs, review-ready schedule fallback, cross-student privacy and staff rejection");
  } finally { await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
