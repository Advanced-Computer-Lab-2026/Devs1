const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed, createRunner, models } = require("./helpers/slotChangeTestDb");
const ScheduleActivity = require("../../src/models/ScheduleActivity");

(async () => {
  const { test, finish } = createRunner("Requirement 125");
  try {
    await startDb();
    const app = buildApp();
    const f = await seed();
    const globalPath = "/api/coordinator/schedule-history";
    const studentPath = "/api/coordinator/students/61-00001/schedule-history";
    const staff = [
      { user: f.viewers.advisor.id, fullName: "Sara Advisor", email: "sara.advisor@guc.edu.eg", role: "ADVISOR" },
      { user: f.viewers.coordinator.id, fullName: "Main Coordinator", email: "coordinator@guc.edu.eg", role: "COORDINATOR" },
      { user: f.viewers.advisor.id, fullName: "Dr. A+B (History)", email: "history.staff@guc.edu.eg", role: "ADVISOR" },
      { user: f.viewers.admin.id, fullName: "Special [Reviewer].*", email: "literal+review@guc.edu.eg", role: "ADMINISTRATOR" },
    ];
    const data = [
      ["2026-11-07T10:00:00Z", "PROCESSED", "s1", "sch1", 0],
      ["2026-11-08T00:00:00Z", "REOPENED", "s2", "sch2", 1],
      ["2026-11-08T12:00:00Z", "REOPENED", "s1", "sch1", 2],
      ["2026-11-09T10:00:00Z", "PROCESSED", "s1", "sch1", 1],
      ["2026-11-09T23:00:00Z", "PROCESSED", "s2", "sch2", 0],
      ["2026-11-10T10:00:00Z", "PROCESSED", "s1", "sch1", 3],
    ];
    const saved = await ScheduleActivity.create(data.map(([occurredAt, action, student, schedule, actor], index) => ({
      student: f.students[student]._id, schedule: f.schedules[schedule]._id, action, scheduleVersion: index + 1,
      staff: staff[actor], occurredAt: new Date(occurredAt), ...(action === "REOPENED" ? { reopeningReason: "Makeup result" } : {}),
    })));
    const get = (query = {}, viewer = f.viewers.coordinator, route = globalPath) => {
      const req = request(app).get(route).query(query);
      if (viewer) req.set("Authorization", bearer(viewer));
      return req;
    };
    const expectEntries = (response, indices) => {
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.count, indices.length);
      assert.deepEqual(response.body.entries.map((entry) => entry.id), indices.map((index) => String(saved[index]._id)));
    };
    await test("both staff roles search full and partial student IDs with newest-first results", async () => {
      for (const viewer of [f.viewers.coordinator, f.viewers.admin]) {
        expectEntries(await get({ search: "61-00001" }, viewer), [5, 3, 2, 0]);
        expectEntries(await get({ search: "00002" }, viewer), [4, 1]);
        expectEntries(await get({ search: "61-0000" }, viewer), [5, 4, 3, 2, 1, 0]);
      }
    });
    await test("staff names match partial text, case-insensitively, with surrounding whitespace trimmed", async () => {
      expectEntries(await get({ search: "  sArA  " }), [4, 0]);
      expectEntries(await get({ search: "main coordinator" }), [3, 1]);
    });
    await test("staff GUC email matches full and partial text case-insensitively", async () => {
      expectEntries(await get({ search: "SARA.ADVISOR@GUC.EDU.EG" }), [4, 0]);
      expectEntries(await get({ search: "history.staff@" }), [2]);
      expectEntries(await get({ search: "literal+review@guc.edu.eg" }), [5]);
    });
    await test("regex characters are literal, not patterns or wildcards", async () => {
      expectEntries(await get({ search: "A+B (History)" }), [2]);
      expectEntries(await get({ search: "[Reviewer].*" }), [5]);
      expectEntries(await get({ search: ".*" }), [5]);
      expectEntries(await get({ search: "61-0000." }), []);
    });
    await test("search intersects the existing action and inclusive date filters", async () => {
      expectEntries(await get({ search: "guc.edu.eg", action: "REOPENED", occurredFrom: "2026-11-08", occurredTo: "2026-11-08" }), [2, 1]);
      expectEntries(await get({ search: "61-00001", action: "REOPENED", occurredTo: "2026-11-08" }), [2]);
      expectEntries(await get({ search: "sara", action: "REOPENED" }), []);
    });
    await test("student-scoped search cannot widen access to other student histories", async () => {
      for (const viewer of [f.viewers.coordinator, f.viewers.admin]) {
        expectEntries(await get({ search: "61-00002" }, viewer, studentPath), []);
        expectEntries(await get({ search: "sara" }, viewer, studentPath), [0]);
        expectEntries(await get({ search: "61-00001" }, viewer, studentPath), [5, 3, 2, 0]);
      }
    });
    await test("unmatched searches return successful empty responses; clearing search restores history", async () => {
      expectEntries(await get({ search: "not-a-recorded-person" }), []);
      expectEntries(await get({ search: "99-99999" }), []);
      for (const query of [{}, { search: "" }, { search: "   " }]) expectEntries(await get(query), [5, 4, 3, 2, 1, 0]);
      expectEntries(await get({ search: "  ", action: "REOPENED" }), [2, 1]);
    });
    await test("staff search uses recorded snapshots even after account rename", async () => {
      await models.User.updateOne({ _id: f.viewers.advisor.id }, { $set: { fullName: "Renamed Staff", email: "renamed.staff@guc.edu.eg" } }, { runValidators: true });
      expectEntries(await get({ search: "Sara" }), [4, 0]);
      expectEntries(await get({ search: "renamed.staff" }), []);
    });
    await test("Joi rejects overlong, array, object, null-byte and unknown query inputs before reads", async () => {
      for (const path of [globalPath, studentPath]) {
        for (const query of [{ search: "x".repeat(101) }, { search: ["sara", "coordinator"] }, { search: { $ne: "" } }, { search: "bad\u0000search" }, { search: "sara", unexpected: "field" }]) {
          const result = await get(query, f.viewers.coordinator, path);
          assert.equal(result.status, 400, JSON.stringify(query));
          assert.equal(result.body.message, "Invalid request.");
          assert.ok(result.body.errors.length);
        }
      }
      expectEntries(await get({ search: "x".repeat(100) }), []);
    });
    await test("anonymous, student and advisor users remain forbidden from search endpoints", async () => {
      for (const route of [globalPath, studentPath]) {
        assert.equal((await get({ search: "Sara" }, null, route)).status, 401);
        for (const viewer of [f.viewers.advisor, f.viewers.student1]) assert.equal((await get({ search: "Sara" }, viewer, route)).status, 403);
      }
    });
    await test("search never changes stored activity records", async () => {
      const before = await ScheduleActivity.find().sort({ _id: 1 }).lean();
      await get({ search: "Sara" });
      await get({ search: "61-00001" }, f.viewers.admin, studentPath);
      assert.deepEqual(await ScheduleActivity.find().sort({ _id: 1 }).lean(), before);
    });
    await test("student lookup failures retain the generic API error contract", async () => {
      const original = models.Student.find;
      const originalError = console.error;
      models.Student.find = () => { throw new Error("Private lookup error"); };
      console.error = () => {};
      try {
        const response = await get({ search: "Sara" });
        assert.equal(response.status, 500);
        assert.deepEqual(response.body, { message: "Unable to load the schedule history." });
      } finally { models.Student.find = original; console.error = originalError; }
    });
    if (process.argv.includes("--ui")) {
      const path = require("node:path");
      const { pathToFileURL } = require("node:url");
      const { runScheduleHistorySearchUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteScheduleHistorySearch.mjs")).href);
      const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
      try { await runScheduleHistorySearchUi({ baseUrl: `http://127.0.0.1:${server.address().port}`, viewers: f.viewers, bearer, test }); }
      finally { await new Promise((resolve) => server.close(resolve)); }
    }
  } finally { await stopDb(); finish(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
