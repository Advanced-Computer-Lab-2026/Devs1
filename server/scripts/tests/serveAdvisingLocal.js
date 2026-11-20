#!/usr/bin/env node
// Local test environment for the advising requirements (40, 46, 48, 59, 60,
// 63-68, 81, 82, 121-123), for browser testing and evaluation demos.
//
//   cd server
//   node scripts/tests/serveAdvisingLocal.js        (then, in client: npm run dev)
//
// 1. Starts an in-memory MongoDB replica set on 127.0.0.1:27999 (database
//    "devs1local"). Nothing is written to Atlas or any shared database, and
//    everything is discarded when the script stops.
// 2. Runs the project's own seed scripts in dependency order.
// 3. Creates published course offerings for every course of the current term
//    through the app's createCourseOffering service, so its validation applies.
// 4. Adds the extra test cases from helpers/advisingLocalScenarios.js, then
//    recounts every group's seats with reconcileSlotChangeSeatCounts.js.
// 5. Starts the real API (src/server.js) on port 5000 with emails printed to the console.
//
// Optional: DEADLINE_DAYS=2 moves the advising deadline 2 days ahead (requirement 121).
// Accounts and walkthroughs: docs/testing/advising-local-test-guide.md
const path = require("node:path");
const { spawn } = require("node:child_process");

const SERVER = path.resolve(__dirname, "../..");
process.env.MONGOMS_DOWNLOAD_DIR ||= path.join(SERVER, "node_modules/.cache/mongodb-memory-server");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const mongoose = require("mongoose");

const PORT = 27999;
const DAY = 24 * 60 * 60 * 1000;
const log = (...args) => console.log("[local]", ...args);

// Every in-process connection must be the in-memory database started here.
const connectLocal = async (uri) => {
  await mongoose.connect(uri);
  const { host, port, name } = mongoose.connection;
  if (host !== "127.0.0.1" || Number(port) !== PORT || name !== "devs1local") {
    await mongoose.disconnect();
    throw new Error(`Refusing to continue: connected to ${host}:${port}/${name}, not the local database.`);
  }
};

let replSet;
let server;
(async () => {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    instanceOpts: [{ port: PORT }],
  });
  const uri = replSet.getUri("devs1local");
  if (!uri.startsWith(`mongodb://127.0.0.1:${PORT}/`)) throw new Error("Refusing to continue: not the local database.");
  // The seeds load server/.env with dotenv, which never overrides variables
  // that are already set, so they use this local database.
  const env = { ...process.env, MONGODB_URI: uri, TEST_MONGODB_URI: uri, EMAIL_MODE: "console" };
  log("database", uri);

  // Asynchronous on purpose: a blocking spawnSync stops this process from
  // draining mongod's output, which freezes the database.
  const run = (script, args = []) => new Promise((resolve, reject) => {
    const file = path.basename(script);
    const child = spawn(process.execPath, [script, ...args], { cwd: SERVER, env });
    let output = "";
    child.stdout.on("data", (data) => { output += data; });
    child.stderr.on("data", (data) => { output += data; });
    const timer = setTimeout(() => child.kill(), 120000);
    child.on("close", (code) => {
      clearTimeout(timer);
      log(`${file}: exit ${code}`);
      // Some seeds report a failure but still exit 0.
      if (code !== 0 || /seeding failed|reconciliation failed/i.test(output)) {
        reject(new Error(`${file} failed:\n${output.trim().split("\n").slice(-5).join("\n")}`));
      } else resolve();
    });
  });
  const seed = (file) => run(`scripts/seeds/${file}`);
  await seed("seedAcademicTerms.js");
  await seed("seedCourses.js");
  await seed("seedDatabase.js");
  await seed("seedTranscripts.js");
  await seed("seedBachelorProjects.js");

  await connectLocal(uri);
  const AcademicTerm = require("../../src/models/AcademicTerm");
  const Course = require("../../src/models/Course");
  const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
  const { createCourseOffering } = require("../../src/services/courseOfferingService");
  const { SLOT_TIME_PAIRS } = require("../../src/constants/slotTimes");

  // Open advising now (the seeded window may start later).
  const current = await getCurrentActiveAcademicTerm();
  const update = { advisingStartDate: new Date(Date.now() - 7 * DAY) };
  if (process.env.DEADLINE_DAYS) update.advisingDeadline = new Date(Date.now() + Number(process.env.DEADLINE_DAYS) * DAY);
  await AcademicTerm.updateOne({ _id: current._id }, { $set: update });
  const term = await AcademicTerm.findById(current._id).lean();
  log(`current term ${term.season} ${term.academicYear}, advising deadline ${term.advisingDeadline.toISOString()}`);

  // Offerings for every course of this season: two study groups per major,
  // spread over distinct day/slot cells and rooms. Lecture capacity equals the
  // sum of its tutorial capacities (30), as the offering rules require.
  const days = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY"];
  const cells = days.flatMap((day) => SLOT_TIME_PAIRS.map((pair) => ({ day, startTime: pair.start, endTime: pair.end })));
  const teachingRooms = ["c2", "c3", "c4", "c5", "c6", "c7", "b1", "b2", "b3", "b4", "d1", "d2", "d3", "d4"]
    .flatMap((building) => [1, 2, 3].flatMap((floor) =>
      Array.from({ length: 10 }, (_, i) => `${building}.${floor}${String(i + 1).padStart(2, "0")}`)));
  let cell = 0; let lectureRoom = 0; let teachingRoom = 0;
  const nextCell = () => cells[cell++ % cells.length];
  const semesterFor = (course, major) =>
    (course.majorSemesters || []).find((item) => item.major === major)?.semester || course.recommendedSemester;

  const courses = (await Course.find({ offeringSeasons: term.season }).lean())
    .sort((a, b) => (a.recommendedSemester || 0) - (b.recommendedSemester || 0) || a.code.localeCompare(b.code));
  let created = 0; const failed = [];
  for (const course of courses) {
    const majors = (course.majors || []).filter((major) => semesterFor(course, major));
    if (!majors.length) continue;
    const eligibleGroups = majors.flatMap((major) =>
      [1, 2].map((n) => ({ major, semester: semesterFor(course, major), studyGroup: String(n) })));
    const groups = [];
    for (const major of majors) {
      for (const n of [1, 2]) {
        const lectureRows = Math.ceil((course.lectureHours || 0) / 2);
        for (let i = 0; i < lectureRows; i += 1) {
          const biweekly = course.lectureHours % 2 === 1 && i === lectureRows - 1;
          groups.push({ type: "LECTURE", major, groupNumber: n, frequency: biweekly ? "BIWEEKLY" : "WEEKLY",
            ...nextCell(), room: `H${(lectureRoom++ % 20) + 1}`, maximumCapacity: 30 });
        }
        for (const [type, hours] of [["TUTORIAL", course.tutorialHours], ["LAB", course.labHours]]) {
          for (let i = 0; i < Math.round((hours || 0) / 2); i += 1) {
            groups.push({ type, major, groupNumber: n, ...(type === "TUTORIAL" ? { lectureGroupNumber: n } : {}),
              frequency: "WEEKLY", ...nextCell(), room: teachingRooms[teachingRoom++ % teachingRooms.length], maximumCapacity: 30 });
          }
        }
      }
    }
    try {
      await createCourseOffering({ course: String(course._id), academicTerm: String(term._id), publicationStatus: "PUBLISHED",
        instructors: [{ fullName: `Dr. ${course.code} Instructor`, email: "instructor@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups, groups });
      created += 1;
    } catch (error) {
      failed.push(`${course.code}: ${error.message}`);
    }
  }
  log(`course offerings created: ${created}${failed.length ? ` (skipped ${failed.length}: ${failed.slice(0, 3).join("; ")})` : ""}`);
  await mongoose.disconnect();

  await seed("seedAdvisingData.js");
  await seed("seedScheduleCalendarData.js");

  await connectLocal(uri);
  const { applyAdvisingScenarios } = require("./helpers/advisingLocalScenarios");
  for (const line of await applyAdvisingScenarios(term)) log(`scenario ${line}`);
  await mongoose.disconnect();

  // The seeds place students in groups without counting their seats, and an
  // approved slot change (requirement 48) refuses to free a seat that was never
  // counted. Recount every group from the seeded schedules.
  await run("scripts/migrations/reconcileSlotChangeSeatCounts.js", ["--apply", "--all-offerings"]);

  server = spawn(process.execPath, ["src/server.js"], { cwd: SERVER, env: { ...env, PORT: "5000" }, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (data) => process.stdout.write(`[server] ${data}`));
  server.stderr.on("data", (data) => process.stdout.write(`[server] ${data}`));
  log("API on http://localhost:5000. Start the client with: cd client && npm run dev");
  const stop = async () => { server.kill(); await replSet.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
})().catch(async (error) => {
  console.error("[local] failed:", error.message);
  // Do not leave the database or API running on their ports.
  if (server) server.kill();
  await mongoose.disconnect().catch(() => {});
  if (replSet) await replSet.stop().catch(() => {});
  process.exit(1);
});
