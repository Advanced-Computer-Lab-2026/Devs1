// Real routes/Joi/Mongoose against a disposable local MongoDB; never uses .env/Atlas.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Activity = require("../../src/models/ScheduleActivity");
const { generateScheduleActivitiesCsv } = require("../../src/services/scheduleActivityService");

(async () => {
  await startDb();
  let http;
  try {
    const viewers = {};
    for (const role of ["ADMINISTRATOR", "COORDINATOR", "ADVISOR", "STUDENT"]) {
      const user = await User.create({ username: `history-${role}`, fullName: `History ${role}`, email: `history-${role.toLowerCase()}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`, passwordHash: "isolated-test-hash", role, accountStatus: "ACTIVE" });
      viewers[role] = { id: String(user._id), role, fullName: user.fullName, email: user.email };
    }
    const term = await AcademicTerm.create({ academicYear: "2026/2027", season: "WINTER",
      termStartDate: "2026-09-01", termEndDate: "2027-02-28", teachingStartDate: "2026-09-15", teachingEndDate: "2027-02-15",
      registrationStartDate: "2026-08-01", registrationEndDate: "2026-08-31", advisingDeadline: "2026-09-10", wholeScheduleSwapDeadline: "2026-09-30" });
    const students = [];
    const schedules = [];
    for (let index = 0; index < 2; index++) {
      const user = index === 0 ? viewers.STUDENT : await User.create({ username: "history-second", fullName: "Second Student", email: "second-history@student.guc.edu.eg", passwordHash: "isolated-test-hash", role: "STUDENT" });
      const student = await Student.create({ user: user.id || user._id, studentId: `61-0000${index + 1}`, studentType: "ADVISING", major: "CS", gpa: 2, currentSemester: 5, academicStanding: "GOOD_ACADEMIC_STANDING" });
      students.push(student);
      schedules.push(await Schedule.create({ student: student._id, academicTerm: term._id, scheduleType: "ADVISING", status: "PROCESSED", version: 30, entries: [], registeredCreditHours: 0 }));
    }
    for (let index = 0; index < 27; index++) {
      const staff = index % 2 ? viewers.COORDINATOR : viewers.ADVISOR;
      await Activity.create({ student: students[index % 2]._id, schedule: schedules[index % 2]._id,
        action: index % 3 ? "PROCESSED" : "REOPENED", scheduleVersion: index + 1,
        staff: { user: staff.id, fullName: staff.role === "ADVISOR" ? "Dr. Sara Advisor" : "Main Coordinator", email: staff.email, role: staff.role },
        reopeningReason: index % 3 ? undefined : index === 0 ? '=1+1, "review"\nFollow up' : "Review makeup result.",
        occurredAt: index === 26 ? "2026-11-17T00:00:00.000Z" : index === 25 ? "2026-11-16T23:59:59.999Z" : new Date(Date.UTC(2026, 10, 16, 0, index)) });
    }
    const app = buildApp();
    const get = (url, role = "COORDINATOR") => request(app).get(url).set("Authorization", bearer(viewers[role]));
    assert.equal((await request(app).get("/api/schedule-activities")).status, 401);
    for (const role of ["ADVISOR", "STUDENT"]) {
      assert.equal((await get("/api/schedule-activities", role)).status, 403);
      assert.equal((await get("/api/schedule-activities/export", role)).status, 403);
    }
    for (const role of ["COORDINATOR", "ADMINISTRATOR"]) assert.equal((await get("/api/schedule-activities", role)).status, 200);
    console.log("PASS real authentication and role restrictions for list/export");
    const all = (await get("/api/schedule-activities")).body;
    assert.equal(all.count, 27);
    assert.equal(all.activities[0].scheduleVersion, 27);
    assert(all.activities.every(row => row.academicTerm === "Winter 2026/2027" && row.student.studentId && row.staff.fullName && row.staff.email && row.staff.role && row.occurredAt));
    const legacy = (await get("/api/coordinator/schedule-history")).body;
    assert.deepEqual(legacy.entries.map(row => row.id), all.activities.map(row => row.id));
    assert.equal(legacy.entries[0].academicTerm, all.activities[0].academicTerm);
    console.log("PASS shared collection, populated academic term, all required fields and newest-first legacy parity");
    for (const query of ["search=61-00001", "search=Sara", "search=history-advisor%40guc.edu.eg"]) {
      const found = await get(`/api/schedule-activities?${query}`);
      assert.equal(found.status, 200);
      assert.equal(found.body.count, 14);
    }
    const combined = (await get("/api/schedule-activities?search=Sara&action=REOPENED&from=2026-11-16&to=2026-11-16")).body;
    assert.equal(combined.count, 5);
    const boundary = (await get("/api/schedule-activities?from=2026-11-16&to=2026-11-16")).body;
    assert.equal(boundary.count, 26);
    assert(boundary.activities.some(row => row.scheduleVersion === 26));
    const scoped = (await get("/api/schedule-activities?studentId=61-00002")).body;
    assert(scoped.activities.every(row => row.student.studentId === "61-00002"));
    assert.equal((await get("/api/schedule-activities?search=nobody")).body.count, 0);
    assert.equal((await get("/api/schedule-activities?studentId=61-99999")).body.count, 0);
    const local = (await get("/api/coordinator/students/61-00001/schedule-history?occurredFrom=2026-11-16&occurredTo=2026-11-16")).body;
    assert.equal(local.count, 13);
    const localPath = "/api/coordinator/students/61-00001/schedule-history";
    assert.equal((await get(`${localPath}?search=61-00001`)).body.count, 0, "Local search must not match student ID");
    assert((await get(`${localPath}?search=Sara`)).body.count > 0, "Local staff name search");
    assert((await get(`${localPath}?search=advisor%40guc.edu.eg`)).body.count > 0, "Local staff email search");
    assert.equal((await get(`${localPath}?search=.*`)).body.count, 0, "Search is literal, not a regex");
    assert.equal((await get(`${localPath}?occurredFrom=2026-11-18&occurredTo=2026-11-16`)).status, 400);

    assert(local.entries.every(row => row.studentId === "61-00001"));
    console.log("PASS student/staff name/email search, combined filters, inclusive UTC boundaries, empty and local scoped history");
    for (const query of ["action=INVALID", "from=2026-02-31", "from=2026-11-18&to=2026-11-16", "search=%00", "search=" + "x".repeat(161), "unknown=yes", "studentId[$ne]=x"]) {
      for (const endpoint of ["/api/schedule-activities", "/api/schedule-activities/export"]) assert.equal((await get(`${endpoint}?${query}`)).status, 400, query);
    }
    const invalid = new Activity({ student: students[0]._id, schedule: schedules[0]._id, action: "INVALID", scheduleVersion: 0, staff: { fullName: "Actor", email: "actor@guc.edu.eg", role: "STUDENT" } });
    await assert.rejects(invalid.validate(), { name: "ValidationError" });
    console.log("PASS Joi on list/export rejects invalid/nested inputs; Mongoose rejects invalid audit records");
    const csv = await get("/api/schedule-activities/export?search=Sara&action=REOPENED&from=2026-11-16&to=2026-11-16");
    assert.equal(csv.status, 200);
    assert.match(csv.headers["content-type"], /text\/csv/);
    assert.match(csv.text, /^Student ID,Student Name,Academic Term,Action,Schedule Version,Staff Member Name,Staff Member Email,Staff Member Role,Date and Time,Reopening Reason/);
    assert.match(csv.text, /Winter 2026\/2027/);
    assert.match(csv.text, /"'=1\+1, ""review""\nFollow up"/);
    assert.equal((csv.text.match(/,REOPENED,/g) || []).length, combined.count);
    const fullCsv = await get("/api/schedule-activities/export");
    assert.equal((fullCsv.text.match(/,(?:REOPENED|PROCESSED),/g) || []).length, 27);
    assert.equal(generateScheduleActivitiesCsv([]).split("\r\n").length, 1);
    assert.equal(await Activity.countDocuments(), 27);
    console.log("PASS filtered CSV parity, all pages exported, escaping/formula safety and unchanged audit persistence");
    if (process.argv.includes("--ui")) {
      http = app.listen(0, "127.0.0.1");
      await new Promise(resolve => http.once("listening", resolve));
      const { runUnifiedHistoryUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testUnifiedScheduleHistory.mjs")).href);
      await runUnifiedHistoryUi({ baseUrl: `http://127.0.0.1:${http.address().port}`, viewers, bearer });
    }
  } finally { if (http) await new Promise(resolve => http.close(resolve)); await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
