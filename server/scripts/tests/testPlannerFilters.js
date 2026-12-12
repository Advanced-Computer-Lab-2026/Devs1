// Uses only the disposable local replica set, never the configured shared database.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");
const { DateTime, Settings } = require("luxon");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const Task = require("../../src/models/PlannerTask");
const Student = require("../../src/models/Student");
const Category = require("../../src/models/PlannerCategory");

(async () => {
  await startDb();
  const previousNow = Settings.now;
  try {
    const fixture = await seed({ scheduleStatus: "PROCESSED" });
    const app = buildApp();
    const owner = await Student.findOne({ user: fixture.viewers.normal.id });
    Settings.now = () => Date.UTC(2026, 11, 9, 10);
    const today = DateTime.now().setZone("Africa/Cairo");
    const records = [
      ["A", "2026-12-09", "2026-12-09", 15],
      ["B", "2026-12-10", "2026-12-08", 30],
      ["C", "2026-12-06", "2026-12-12", 45],
      ["D", "2026-12-12", null, 60],
      ["E", "2026-12-13", "2026-12-13", 75],
      ["F", null, null, null],
    ];
    await Task.insertMany(records.map(([title, scheduledDate, dueDate, durationMinutes], index) => ({
      owner: owner._id, title, scheduledDate, dueDate, durationMinutes, requestId: crypto.randomUUID(),
      createdAt: today.minus({ days: 10 - index }).toJSDate(),
    })));
    await Task.create({ owner: owner._id, title: "G", scheduledStart: today.set({ hour: 10, minute: 0, second: 0, millisecond: 0 }).toJSDate(), durationMinutes: 60, dueDate: "2026-12-09", requestId: crypto.randomUUID() });
    await Task.create({ owner: owner._id, title: "H", scheduledDate: "2026-12-09", completed: true, durationMinutes: 30, dueDate: "2026-12-08", requestId: crypto.randomUUID() });
    await Task.create({ owner: fixture.students.s2._id, title: "Foreign task", scheduledDate: "2026-12-09", requestId: crypto.randomUUID() });
    const list = async (query = {}, status = 200, viewer = fixture.viewers.normal) => {
      let call = request(app).get("/api/planner/tasks").query(query);
      if (viewer) call = call.set("Authorization", bearer(viewer));
      const response = await call;
      assert.equal(response.status, status, JSON.stringify(response.body));
      return response.body;
    };
    const titles = async query => (await list(query)).tasks.map(task => task.title);
    const matches = async (query, expected) => assert.deepEqual((await titles(query)).sort(), [...expected].sort(), JSON.stringify(query));
    await matches({ dateFilter: "none" }, ["F"]);
    await matches({ dateFilter: "today" }, ["A"]);
    await matches({ dateFilter: "tomorrow" }, ["B"]);
    await matches({ dateFilter: "week" }, ["A", "B", "C", "D"]);
    await matches({ dateFilter: "custom", dateFrom: "2026-12-09", dateTo: "2026-12-10" }, ["A", "B"]);
    await matches({ dueFilter: "overdue" }, ["B"]);
    await matches({ dueFilter: "today" }, ["A"]);
    await matches({ dueFilter: "week" }, ["A", "B", "C"]);
    await matches({ dueFilter: "none" }, ["D", "F"]);
    for (const [durationFilter, expected] of [["none", ["F"]], ["short", ["A", "B"]], ["medium", ["C", "D"]], ["long", ["E"]]]) await matches({ durationFilter }, expected);
    await matches({ dateFilter: "week", dueFilter: "none", durationFilter: "medium", category: "none", search: "D" }, ["D"]);
    const counts = (await list({ dateFilter: "today" })).counts;
    assert.deepEqual(counts, { pending: 1, todo: 1, done: 1 });
    await matches({ dateFilter: "today", bucket: "todo" }, ["G"]);
    await matches({ dateFilter: "today", bucket: "done" }, ["H"]);
    for (const [sort, expected] of [
      ["date", ["C", "A", "B", "D", "E", "F"]],
      ["dueDate", ["B", "A", "C", "E", "F", "D"]],
      ["duration", ["A", "B", "C", "D", "E", "F"]],
      ["newest", ["F", "E", "D", "C", "B", "A"]],
    ]) assert.deepEqual(await titles({ sort }), expected, sort);
    for (const query of [
      { dateFilter: "bad" }, { dueFilter: "tomorrow" }, { durationFilter: "bad" }, { sort: "title" },
      { dateFilter: "custom" }, { dateFilter: "custom", dateFrom: "2026-02-30", dateTo: "2026-12-10" },
      { dateFilter: "custom", dateFrom: "2026-12-10", dateTo: "2026-12-09" },
      { dateFrom: "2026-12-10" }, { durationFilter: { $ne: "none" } },
    ]) await list(query, 400);
    await list({ dateFilter: "today" }, 401, null);
    await list({ dateFilter: "today" }, 403, fixture.viewers.advisor);
    if (process.argv.includes("--ui")) {
      const path = require("node:path");
      const { spawn } = require("node:child_process");
      const server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
      try {
        await new Promise((resolve, reject) => {
          const child = spawn(process.execPath, ["testSuitePlannerFilters.mjs"], {
            cwd: path.resolve(__dirname, "../../../client"), stdio: "inherit",
            env: { ...process.env, PLANNER_FILTERS_API: `http://127.0.0.1:${server.address().port}`, PLANNER_FILTERS_TOKEN: bearer(fixture.viewers.normal) },
          });
          child.on("error", reject);
          child.on("exit", code => code === 0 ? resolve() : reject(new Error(`Planner filter browser tests exited with ${code}`)));
        });
      } finally { await new Promise(resolve => server.close(resolve)); }
    }
    // Cairo is already on the next day while the UTC date is still December 8.
    Settings.now = () => Date.UTC(2026, 11, 8, 22, 30);
    await matches({ dateFilter: "today" }, ["A"]);
    Settings.now = () => Date.UTC(2026, 11, 6, 10); // Sunday includes the following Saturday.
    await matches({ dateFilter: "week" }, ["A", "B", "C", "D"]);
    Settings.now = () => Date.UTC(2026, 11, 12, 10);
    await matches({ dateFilter: "week" }, ["A", "B", "C", "D"]);
    await Task.insertMany(Array.from({ length: 55 }, (_, index) => ({ owner: owner._id, title: `Paged ${index}`, scheduledDate: "2026-12-09", durationMinutes: index < 5 ? null : 15, dueDate: index < 5 ? null : "2026-12-10", requestId: crypto.randomUUID(), createdAt: today.minus({ minutes: index }).toJSDate() })));
    for (const sort of ["date", "dueDate", "duration", "newest"]) {
      const query = { search: "Paged", dateFilter: "custom", dateFrom: "2026-12-09", dateTo: "2026-12-09", sort };
      const first = await list(query), second = await list({ ...query, page: 2 });
      assert.equal(first.tasks.length, 50); assert.equal(second.tasks.length, 5);
      assert.equal(first.total, 55); assert.equal(first.counts.pending, 55);
      assert.equal(new Set([...first.tasks, ...second.tasks].map(task => task.id)).size, 55);
      if (["dueDate", "duration"].includes(sort)) assert(second.tasks.every(task => task.durationMinutes === null), "Missing values sort after all defined values across pages");
    }
    Settings.now = () => Date.UTC(2026, 11, 9, 10);
    const completionRecords = [
      ["Completion yesterday", "2026-12-08T21:59:59.999Z", "2026-12-09"],
      ["Completion midnight", "2026-12-08T22:00:00.000Z", "2026-12-10"],
      ["Completion today", "2026-12-09T01:00:00.000Z", null],
      ["Completion old", "2026-12-05T10:00:00.000Z", null],
    ];
    await Task.create(completionRecords.map(([title, completedAt, scheduledDate]) => ({ owner: owner._id, title, completed: true, completedAt, scheduledDate, durationMinutes: 30, requestId: crypto.randomUUID() })));
    const legacy = await Task.create({ owner: owner._id, title: "Completion legacy", completed: true, requestId: crypto.randomUUID() });
    await Task.collection.updateOne({ _id: legacy._id }, { $unset: { completedAt: "" } });
    await Task.create({ owner: fixture.students.s2._id, title: "Completion foreign", completed: true, requestId: crypto.randomUUID() });
    const completionQuery = { bucket: "done", search: "Completion " };
    await matches({ ...completionQuery, completionFilter: "today" }, ["Completion midnight", "Completion today"]);
    await matches({ ...completionQuery, completionFilter: "yesterday" }, ["Completion yesterday"]);
    await matches({ ...completionQuery, completionFilter: "week" }, ["Completion yesterday", "Completion midnight", "Completion today"]);
    await matches({ ...completionQuery, completionFilter: "none" }, ["Completion legacy"]);
    await matches({ ...completionQuery, completionFilter: "custom", completionFrom: "2026-12-08", completionTo: "2026-12-09" }, ["Completion yesterday", "Completion midnight", "Completion today"]);
    const combined = { ...completionQuery, completionFilter: "today", dateFilter: "tomorrow", durationFilter: "short", category: "none" };
    await matches(combined, ["Completion midnight"]);
    assert.deepEqual((await list(combined)).counts, { pending: 0, todo: 0, done: 1 });
    await matches({ bucket: "pending", completionFilter: "today" }, []);
    for (const query of [
      { completionFilter: "bad" }, { completionFilter: "tomorrow" }, { completionFilter: "custom" },
      { completionFilter: "custom", completionFrom: "2026-02-30", completionTo: "2026-12-09" },
      { completionFilter: "custom", completionFrom: "2026-12-10", completionTo: "2026-12-09" },
      { completionFrom: "2026-12-09" }, { completionFilter: { $ne: "none" } },
    ]) await list(query, 400);
    const { DEFAULT_TASK_FILTERS, matchesTaskFilters, matchesCalendarFilters } = await import("../../../client/src/pages/plannerTaskFilters.js");
    const clientFilters = { ...DEFAULT_TASK_FILTERS, completionFilter: "custom", completionFrom: "2026-12-09", completionTo: "2026-12-09" };
    const completed = (await list(completionQuery)).tasks;
    assert.deepEqual(completed.filter(task => matchesTaskFilters(task, clientFilters)).map(task => task.title).sort(), ["Completion midnight", "Completion today"]);
    for (const task of completed) assert.equal(matchesCalendarFilters({ extendedProps: { kind: "task", task } }, clientFilters), matchesTaskFilters(task, clientFilters));
    assert(matchesCalendarFilters({ extendedProps: { kind: "class" } }, clientFilters), "Completion filtering preserves university classes");
    const combinedClientFilters = { ...clientFilters, dateFilter: "custom", dateFrom: "2026-12-10", dateTo: "2026-12-10" };
    assert.deepEqual(completed.filter(task => matchesTaskFilters(task, combinedClientFilters)).map(task => task.title), ["Completion midnight"]);
    Settings.now = () => Date.UTC(2026, 11, 8, 22, 30);
    await matches({ ...completionQuery, completionFilter: "today" }, ["Completion midnight", "Completion today"]);
    Settings.now = () => Date.UTC(2026, 11, 9, 10);
    await Task.create(Array.from({ length: 55 }, (_, index) => ({ owner: owner._id, title: `Completion paged ${index}`, completed: true, completedAt: "2026-12-09T08:00:00.000Z", requestId: crypto.randomUUID() })));
    const completionPages = await Promise.all([1, 2].map(page => list({ bucket: "done", search: "Completion paged", completionFilter: "today", page })));
    assert.deepEqual(completionPages.map(result => result.tasks.length), [50, 5]);
    assert(completionPages.every(result => result.total === 55 && result.counts.done === 55));
    assert.equal(new Set(completionPages.flatMap(result => result.tasks.map(task => task.id))).size, 55);
    console.log("PASS completion presets, inclusive Cairo ranges, separate schedule filtering, legacy dates, combined counts, pagination, invalid queries and matching client/calendar filtering");
    const categoryA = await Category.create({ owner: owner._id, name: "Study", color: "#087f8c" });
    const categoryB = await Category.create({ owner: owner._id, name: "Projects", color: "#8844aa" });
    await Task.updateMany({ owner: owner._id, title: { $in: ["A", "H"] } }, { $set: { category: categoryA._id } });
    await Task.updateOne({ owner: owner._id, title: "B" }, { $set: { category: categoryB._id } });
    const selectedCategories = [String(categoryA._id), String(categoryB._id)];
    await matches({ categories: selectedCategories }, ["A", "B"]);
    await matches({ categories: [String(categoryA._id)] }, ["A"]);
    assert.deepEqual((await list({ categories: selectedCategories })).counts, { pending: 2, todo: 0, done: 1 });
    await matches({ category: String(categoryA._id) }, ["A"]);
    const withUncategorized = await list({ categories: [String(categoryB._id), "none"] });
    assert(withUncategorized.tasks.some(task => task.title === "B"));
    assert(withUncategorized.tasks.some(task => !task.category));
    assert(withUncategorized.tasks.every(task => !task.category || task.category === String(categoryB._id)));
    for (const categories of [["bad"], [String(categoryA._id), String(categoryA._id)], { $ne: "none" }]) await list({ categories }, 400);
    await list({ category: "none", categories: selectedCategories }, 400);
    const categoryFilters = { ...DEFAULT_TASK_FILTERS, categories: selectedCategories };
    assert(matchesCalendarFilters({ extendedProps: { kind: "task", task: { category: String(categoryB._id) } } }, categoryFilters));
    assert(!matchesCalendarFilters({ extendedProps: { kind: "task", task: { category: null } } }, categoryFilters));
    assert(matchesCalendarFilters({ extendedProps: { kind: "task", task: { category: null } } }, { ...categoryFilters, categories: ["none", String(categoryA._id)] }));
    assert(matchesCalendarFilters({ extendedProps: { kind: "class" } }, categoryFilters));
    console.log("PASS multiple categories, Uncategorized combinations, legacy single-category queries, tab counts, validation and calendar matching");
    console.log("PASS all task date/deadline/duration presets, combined filters, inclusive ranges, tab counts, legacy dates, Cairo day/week boundaries, ownership, invalid queries and sorting across pagination");
  } finally {
    Settings.now = previousNow;
    await stopDb();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
