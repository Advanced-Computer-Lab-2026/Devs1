// All database writes are confined to the disposable replica set.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const request = require("supertest");
const { DateTime } = require("luxon");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const Student = require("../../src/models/Student");
const Task = require("../../src/models/PlannerTask");
const Category = require("../../src/models/PlannerCategory");
const Schedule = require("../../src/models/Schedule");
const { exportData } = require("../../src/services/plannerPdfService");

(async () => {
  await startDb();
  try {
    const fixture = await seed({ scheduleStatus: "PROCESSED" });
    await Student.updateOne({ _id: fixture.students.s2._id }, { $set: { studentType: "NORMAL" } });
    await Schedule.updateOne({ _id: fixture.schedules.sch2._id }, { $set: { scheduleType: "STANDARD" } });
    const viewer = fixture.viewers.student2, owner = fixture.students.s2._id;
    const day = DateTime.fromJSDate(fixture.term.teachingStartDate, { zone: "Africa/Cairo" }).plus({ days: 7 }).startOf("day");
    const date = day.toISODate(), app = buildApp();
    const call = (kind, body, as = viewer) => {
      let req = request(app).post(`/api/planner/exports/${kind}/pdf`);
      if (as) req = req.set("Authorization", bearer(as));
      return req.send(body);
    };
    const create = values => Task.create({ owner, title: "Study graphs", requestId: crypto.randomUUID(), scheduledDate: date, ...values });
    const category = await Category.create({ owner, name: "Study", color: "#254b97" });
    await create({ category: category._id, scheduledStart: day.set({ hour: 10 }).toJSDate(), scheduledTime: "10:00", durationMinutes: 60 });
    await create({ title: "Parallel task", scheduledStart: day.set({ hour: 10, minute: 15 }).toJSDate(), scheduledTime: "10:15", durationMinutes: 30 });
    await create({ title: "An overnight task", scheduledDate: day.minus({ days: 1 }).toISODate(), scheduledStart: day.minus({ days: 1 }).set({ hour: 23 }).toJSDate(), scheduledTime: "23:00", durationMinutes: 120 });
    for (let index = 0; index < 53; index++) await create({ title: `Untimed worksheet task ${String(index).padStart(2, "0")}`, durationMinutes: null });
    const foreign = await Student.findOne({ user: fixture.viewers.normal.id });
    await create({ title: "Private other student task", owner: foreign._id });
    const before = await Task.countDocuments();
    assert.equal((await call("plan", { date, view: "daily" }, null)).status, 401);
    assert.equal((await call("plan", { date, view: "daily" }, fixture.viewers.student1)).status, 200);
    for (const as of [fixture.viewers.advisor, fixture.viewers.admin]) assert.equal((await call("plan", { date, view: "daily" }, as)).status, 403);
    for (const body of [{ date: "2026-02-30", view: "daily" }, { date, view: "month" }, { date, view: "daily", owner: String(owner) }, { date, view: "daily", filters: { page: 1 } }, { date, view: "weekly", filters: { dateFilter: "custom", dateFrom: "2026-12-20", dateTo: "2026-12-01" } }]) assert.equal((await call("plan", body)).status, 400, JSON.stringify(body));
    const data = await exportData(owner, viewer, "plan", { date, view: "weekly" });
    assert.equal(data.start.weekday, 7, "Weeks begin on Sunday");
    assert(data.events.some(event => event.extendedProps.kind === "class"));
    assert.equal(data.events.find(event => event.title === "Study graphs").backgroundColor, category.color);
    assert.equal(data.events.find(event => event.title === "Study graphs").textColor, "#ffffff");
    assert.equal(data.events.find(event => event.title === "Parallel task").backgroundColor, "#bae6fd");
    const filtered = await exportData(owner, viewer, "plan", { date, view: "weekly", filters: { search: "No matching personal task" } });
    assert(filtered.events.length > 0 && filtered.events.every(event => event.extendedProps.kind === "class"), "Classes remain when personal tasks are filtered out");
    assert.equal((await call("plan", { date, view: "weekly", filters: { search: "No matching personal task" } })).status, 200, "Valid filter options pass endpoint validation");
    const categorySelection = { categories: [String(category._id), "none"] };
    assert.equal((await call("plan", { date, view: "weekly", filters: categorySelection })).status, 200, "Multiple category selections can be exported");
    const categoryData = await exportData(owner, viewer, "plan", { date, view: "weekly", filters: { categories: [String(category._id)] } });
    assert.deepEqual(categoryData.events.filter(event => event.extendedProps.kind === "task").map(event => event.title), ["Study graphs"]);
    const worksheet = await exportData(owner, viewer, "focus", { date });
    assert.equal(worksheet.tasks.length, 55, "Focus includes all pages and date-only tasks");
    assert.equal(worksheet.tasks[0].title, "Study graphs");
    assert.equal(worksheet.tasks[0].backgroundColor, category.color, "Focus cards use their category colors");
    assert.equal(worksheet.tasks[1].title, "Parallel task");
    assert(!worksheet.tasks.some(task => task.title.includes("Private")));
    const pdfjs = await import("../../../client/node_modules/pdfjs-dist/legacy/build/pdf.mjs");
    const artifacts = path.resolve(__dirname, "../../../../artifacts/planner-pdf");
    await fs.mkdir(artifacts, { recursive: true });
    for (const [kind, body, filename] of [["plan", { date, view: "weekly" }, "weekly.pdf"], ["plan", { date, view: "daily" }, "daily.pdf"], ["focus", { date }, "focus.pdf"], ["focus", { date: day.plus({ years: 1 }).toISODate() }, "focus-empty.pdf"]]) {
      const response = await call(kind, body);
      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /application\/pdf/);
      const bytes = response.body;
      assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
      await fs.writeFile(path.join(artifacts, filename), bytes);
      const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
      const document = await loadingTask.promise;
      const first = await document.getPage(1), size = first.getViewport({ scale: 1 });
      assert.equal(size.width > size.height, kind === "focus" || body.view === "weekly");
      if (kind === "focus") {
        for (let index = 1; index <= document.numPages; index++) {
          const page = await document.getPage(index), items = (await page.getTextContent()).items;
          const notes = items.find(item => item.str === "Notes");
          assert(notes && notes.transform[4] > size.width / 2, "Every Focus page has notes on the right");
          assert(items.some(item => item.str.startsWith("Tasks") && item.transform[4] < size.width / 2), "Focus task column is on the left");
          assert.equal(page.getViewport({ scale: 1 }).width > page.getViewport({ scale: 1 }).height, true);
        }
      }
      if (kind === "plan") {
        const items = (await first.getTextContent()).items;
        const firstText = items.map(item => item.str).join(" ");
        assert(firstText.includes("00:00") && firstText.includes("24:00"), "Calendar includes all 24 hours");
        assert(!firstText.includes("PERSONAL PLANNER") && !firstText.includes("Cairo time"), "Calendar has no header text");
        const study = items.find(item => item.str === "Study");
        const lastHour = items.find(item => item.str === "24:00");
        assert(study && study.transform[5] < lastHour.transform[5], "Category legend is below the calendar");
        if (filename === "weekly.pdf") assert(items.some(item => item.str.startsWith("Sun ")));
        else assert(firstText.includes(day.toFormat("cccc, d LLLL yyyy")), "Daily calendar retains its date above the grid");
      }
      let text = "";
      for (let page = 1; page <= document.numPages; page++) {
        const pageText = (await (await document.getPage(page)).getTextContent()).items.map(item => item.str).join(" ");
        if (kind === "plan" && page > 1) assert(!pageText.includes("Cairo time"), "Event-detail pages omit the student/timezone subtitle");
        text += pageText + " ";
      }
      assert(!text.includes("Private other student task"));
      if (filename === "focus.pdf") { assert(text.includes("Untimed worksheet task 52")); assert(text.includes("Notes")); assert(document.numPages > 1); }
      if (filename === "focus-empty.pdf") assert(text.includes("No tasks planned"));
      if (filename === "daily.pdf") assert(text.includes("An overnight task"));
      console.log(`PASS ${filename}: valid PDF, expected orientation, ${document.numPages} pages, ownership and full content`);
      await loadingTask.destroy();
    }
    assert.equal(await Task.countDocuments(), before, "PDF exports do not modify tasks");
    console.log("PASS student-only export authorization, validation, Sunday weeks, filters/classes, all Focus pages, ordering and no task mutations");
  } finally { await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
