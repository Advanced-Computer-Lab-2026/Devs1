const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed, createRunner } = require("./helpers/slotChangeTestDb");
const ScheduleActivity = require("../../src/models/ScheduleActivity");

(async () => {
  const { test, finish } = createRunner("Requirement 124");
  try {
    await startDb();
    const app = buildApp();
    const f = await seed();
    const globalPath = "/api/coordinator/schedule-history";
    const studentPath = "/api/coordinator/students/61-00001/schedule-history";
    const staff = { user: f.viewers.coordinator.id, fullName: "Main Coordinator", email: "coordinator6@guc.edu.eg", role: "COORDINATOR" };
    const fixtures = [
      ["2026-11-07T23:59:59.999Z", "PROCESSED", "s1", "sch1"],
      ["2026-11-08T00:00:00.000Z", "PROCESSED", "s1", "sch1"],
      ["2026-11-08T12:00:00.000Z", "REOPENED", "s1", "sch1"],
      ["2026-11-08T23:59:59.999Z", "REOPENED", "s2", "sch2"],
      ["2026-11-09T00:00:00.000Z", "PROCESSED", "s2", "sch2"],
      ["2026-11-10T12:00:00.000Z", "PROCESSED", "s1", "sch1"],
    ];
    const saved = await ScheduleActivity.create(fixtures.map(([occurredAt, action, student, schedule], index) => ({
      student: f.students[student]._id, schedule: f.schedules[schedule]._id, action,
      scheduleVersion: index + 1, staff, occurredAt: new Date(occurredAt),
      ...(action === "REOPENED" ? { reopeningReason: "Makeup result" } : {}),
    })));
    const get = (query = {}, viewer = f.viewers.coordinator, path = globalPath) => {
      const call = request(app).get(path).query(query);
      if (viewer) call.set("Authorization", bearer(viewer));
      return call;
    };
    const assertEntries = (response, indices) => {
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.count, indices.length);
      assert.deepEqual(response.body.entries.map((entry) => entry.id), indices.map((index) => String(saved[index]._id)));
    };

    await test("unfiltered history preserves all fields and newest-first ordering for both roles", async () => {
      for (const viewer of [f.viewers.coordinator, f.viewers.admin]) {
        const result = await get({}, viewer);
        assertEntries(result, [5, 4, 3, 2, 1, 0]);
        assert.equal(result.body.entries[2].reopeningReason, "Makeup result");
        assert.deepEqual(result.body.entries[0].staff, { fullName: staff.fullName, email: staff.email, role: staff.role });
      }
    });
    await test("action type filters persisted actions for coordinator and administrator", async () => {
      for (const viewer of [f.viewers.coordinator, f.viewers.admin]) {
        assertEntries(await get({ action: "PROCESSED" }, viewer), [5, 4, 1, 0]);
        assertEntries(await get({ action: "REOPENED" }, viewer), [3, 2]);
      }
    });
    await test("same-day range includes UTC midnight and the final millisecond; excludes both adjacent days", async () => {
      assertEntries(await get({ occurredFrom: "2026-11-08", occurredTo: "2026-11-08" }), [3, 2, 1]);
    });
    await test("from-only and to-only ranges work independently", async () => {
      assertEntries(await get({ occurredFrom: "2026-11-08" }), [5, 4, 3, 2, 1]);
      assertEntries(await get({ occurredTo: "2026-11-07" }), [0]);
    });
    await test("action type and date range intersect instead of replacing one another", async () => {
      assertEntries(await get({ action: "PROCESSED", occurredFrom: "2026-11-08", occurredTo: "2026-11-08" }), [1]);
      assertEntries(await get({ action: "REOPENED", occurredFrom: "2026-11-09" }), []);
    });
    await test("student history applies the same filters without exposing another student's entries", async () => {
      for (const viewer of [f.viewers.coordinator, f.viewers.admin]) {
        const result = await get({ action: "REOPENED", occurredFrom: "2026-11-08", occurredTo: "2026-11-08" }, viewer, studentPath);
        assertEntries(result, [2]);
        assert.deepEqual(result.body.student, { studentId: "61-00001", fullName: "Advising One" });
      }
    });
    await test("no matches retain the existing successful empty response", async () => {
      const result = await get({ occurredFrom: "2027-01-01" });
      assert.deepEqual(result.body, { count: 0, entries: [] });
    });
    await test("Joi rejects invalid enums, dates, timestamps, reversed ranges and query injection on both routes", async () => {
      const invalid = [
        { action: "DELETED" }, { action: "processed" }, { action: "" }, { action: ["PROCESSED", "REOPENED"] },
        { occurredFrom: "bad" }, { occurredTo: "" }, { occurredFrom: "2026-02-30" }, { occurredTo: "2026-02-29" },
        { occurredFrom: "2026-13-01" }, { occurredFrom: "2026-11-08T00:00:00Z" },
        { occurredFrom: "2026-11-09", occurredTo: "2026-11-08" },
        { occurredFrom: ["2026-11-08", "2026-11-09"] }, { action: { $ne: "PROCESSED" } }, { student: "61-00002" },
      ];
      const original = ScheduleActivity.find;
      let reads = 0;
      ScheduleActivity.find = (...args) => { reads++; return original.apply(ScheduleActivity, args); };
      try {
        for (const path of [globalPath, studentPath]) {
          for (const query of invalid) {
            const result = await get(query, f.viewers.coordinator, path);
            assert.equal(result.status, 400, JSON.stringify(query));
            assert.equal(result.body.message, "Invalid request.");
            assert.ok(result.body.errors.length);
          }
        }
        assert.equal(reads, 0, "Invalid input must not reach the activity query");
      } finally { ScheduleActivity.find = original; }
    });
    await test("valid leap day is accepted and clearing filters restores all entries", async () => {
      assertEntries(await get({ occurredFrom: "2024-02-29" }), [5, 4, 3, 2, 1, 0]);
      assertEntries(await get(), [5, 4, 3, 2, 1, 0]);
    });
    await test("anonymous, student and advisor users cannot access filtered history", async () => {
      for (const path of [globalPath, studentPath]) {
        assert.equal((await get({ action: "PROCESSED" }, null, path)).status, 401);
        for (const viewer of [f.viewers.advisor, f.viewers.student1]) {
          assert.equal((await get({ action: "PROCESSED" }, viewer, path)).status, 403);
        }
      }
    });
    await test("filtered student history retains ID and missing-student validation", async () => {
      assert.equal((await get({ action: "REOPENED" }, f.viewers.admin, "/api/coordinator/students/bad/schedule-history")).status, 400);
      assert.equal((await get({}, f.viewers.admin, "/api/coordinator/students/99-99999/schedule-history")).status, 404);
    });
    await test("filter reads and rejected mutation attempts do not change persisted activities", async () => {
      const before = await ScheduleActivity.find().sort({ _id: 1 }).lean();
      await get({ action: "PROCESSED", occurredTo: "2026-11-08" });
      for (const method of ["post", "patch", "delete"]) {
        assert.equal((await request(app)[method](globalPath).set("Authorization", bearer(f.viewers.admin)).send({ action: "PROCESSED" })).status, 404);
      }
      assert.deepEqual(await ScheduleActivity.find().sort({ _id: 1 }).lean(), before);
    });
    await test("database failures retain the generic established error response", async () => {
      const original = ScheduleActivity.find;
      const originalError = console.error;
      ScheduleActivity.find = () => { throw new Error("Private database error"); };
      console.error = () => {};
      try {
        const result = await get({ action: "PROCESSED" });
        assert.equal(result.status, 500);
        assert.deepEqual(result.body, { message: "Unable to load the schedule history." });
      } finally { ScheduleActivity.find = original; console.error = originalError; }
    });
    if (process.argv.includes("--ui")) {
      const { pathToFileURL } = require("node:url");
      const path = require("node:path");
      const { runScheduleHistoryFiltersUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteScheduleHistoryFilters.mjs")).href);
      const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
      try {
        await runScheduleHistoryFiltersUi({ baseUrl: `http://127.0.0.1:${server.address().port}`, viewers: f.viewers, bearer, test });
      } finally { await new Promise((resolve) => server.close(resolve)); }
    }
  } finally {
    await stopDb();
    finish();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
