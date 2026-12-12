const assert = require("node:assert/strict");
const request = require("supertest");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const mongoose = require("mongoose");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const os = require("node:os");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const Room = require("../../src/models/Room");
const User = require("../../src/models/User");
const BachelorOffering = require("../../src/models/BachelorOffering");
const BachelorProject = require("../../src/models/BachelorProject");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const { importRooms, cairoNow, nextSearchWindow } = require("../../src/services/roomService");
const { parseRoomCode, roomLocationKeys } = require("../../src/utils/roomCode");
const source = require("../../data/campusRooms.json");
let count = 0;
const test = async (name, fn) => { await fn(); count += 1; console.log(`PASS ${name}`); };
const nextMonday = () => {
  const d = new Date(`${cairoNow().date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
};

(async () => {
  await startDb();
  try {
    const f = await seed(); await Room.syncIndexes();
    f.offerings.offT.groups.filter((group) => group.type === "TUTORIAL").forEach((group) => { group.day = "MONDAY"; });
    await f.offerings.offT.save();
    const app = buildApp();
    const auth = (role) => bearer(f.viewers[role]);
    const query = { date: nextMonday(), firstSlot: 1, lastSlot: 1, limit: 100 };
    const get = (q = query, role = "student1") => request(app).get("/api/rooms/available").set("Authorization", auth(role)).query(q);
    const patch = (id, body, role = "admin") => request(app).patch(`/api/rooms/${id}`).set("Authorization", auth(role)).send(body);
    await test("Room code extraction preserves suffixes and unknown locations", async () => {
      assert.deepEqual(parseRoomCode(" b2.203 "), { code: "B2.203", building: "B", section: 2, floor: 2, roomNumber: "03" });
      assert.equal(parseRoomCode("B1.01").floor, null);
      assert.equal(parseRoomCode("G.103").section, null);
      assert.equal(parseRoomCode("G.103").floor, 1);
      assert.equal(parseRoomCode("H1").floor, null);
      assert.equal(parseRoomCode("C7.101 CAD Lab").roomNumber, "01");
      assert.deepEqual(roomLocationKeys("Meeting in d2.102-MD"), ["D2.102"]);
    });
    await test("Unauthenticated searches rejected", async () => { assert.equal((await request(app).get("/api/rooms/available").query(query)).status, 401); });
    await test("Empty catalogue is a successful empty search", async () => { const res = await get(); assert.equal(res.status, 200); assert.equal(res.body.total, 0); });
    await test("Admin imports all 247 actual source rooms", async () => {
      assert.equal(source.length, 247);
      const res = await request(app).post("/api/rooms/import").set("Authorization", auth("admin")).send({});
      assert.equal(res.status, 200); assert.equal(res.body.inserted, 247); assert.equal(await Room.countDocuments(), 247);
    });
    const target = await Room.findOne({ code: "B2.202" });
    await test("Parsed room properties persisted", async () => { assert.equal(target.building, "B"); assert.equal(target.section, 2); assert.equal(target.floor, 2); assert.equal(target.roomNumber, "02"); });
    await test("Only administrator can manage or import rooms", async () => {
      for (const role of ["student1", "normal", "advisor", "coordinator"]) {
        assert.equal((await request(app).get("/api/rooms").set("Authorization", auth(role))).status, 403);
        assert.equal((await patch(target.id, { isVisibleToStudents: false }, role)).status, 403);
        assert.equal((await request(app).post("/api/rooms/import").set("Authorization", auth(role)).send({})).status, 403);
      }
    });
    await test("Visibility update persisted and applies to both student types", async () => {
      assert.equal((await patch(target.id, { isVisibleToStudents: false })).status, 200);
      assert.equal((await Room.findById(target.id)).isVisibleToStudents, false);
      for (const role of ["student1", "normal"]) {
        const res = await get({ ...query, building: "B", section: 2, floor: 2 }, role);
        assert.equal(res.status, 200); assert(!res.body.rooms.some((r) => r.code === target.code));
      }
    });
    await test("Active hidden rooms remain visible to all staff roles", async () => {
      for (const role of ["advisor", "coordinator", "admin"]) assert((await get({ ...query, building: "B" }, role)).body.rooms.some((r) => r.code === target.code));
    });
    await test("Reimport is idempotent and preserves admin settings", async () => {
      const result = await importRooms(); assert.equal(result.inserted, 0); assert.equal(result.existing, 247);
      assert.equal((await Room.findById(target.id)).isVisibleToStudents, false);
    });
    await test("Standalone seed CLI works outside the project and preserves settings", async () => {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      const uri = `mongodb://${hello.hosts.join(",")}/${mongoose.connection.name}?replicaSet=${hello.setName}`;
      const { stdout } = await promisify(execFile)(process.execPath, [path.resolve(__dirname, "../seedRooms.js")], {
        cwd: os.tmpdir(), env: { ...process.env, MONGODB_URI: uri }, timeout: 60000,
      });
      assert.match(stdout, /0 inserted, 247 already existed/);
      assert.equal((await Room.findById(target.id)).isVisibleToStudents, false);
      assert.equal(await Room.countDocuments(), 247);
    });
    await test("Deactivated room disappears for everyone but stays in admin catalogue", async () => {
      assert.equal((await patch(target.id, { isActive: false })).status, 200);
      assert(!(await get({ ...query, building: "B" }, "admin")).body.rooms.some((r) => r.code === target.code));
      const res = await request(app).get("/api/rooms").query({ building: "B", section: 2, floor: 2 }).set("Authorization", auth("admin"));
      assert(res.body.rooms.some((r) => r.code === target.code && !r.isActive));
      await patch(target.id, { isActive: true, isVisibleToStudents: true });
    });
    await test("Patch validation prevents mass assignment and coerced booleans", async () => {
      for (const body of [{}, { code: "H99" }, { isActive: "false" }, { isVisibleToStudents: null }, { floor: 9 }]) assert.equal((await patch(target.id, body)).status, 400);
      assert.equal((await patch("bad", { isActive: true })).status, 400);
      assert.equal((await patch("123456789012345678901234", { isActive: true })).status, 404);
    });
    await test("Impossible dates, past dates, invalid slots and unknown filters rejected", async () => {
      for (const changes of [{ date: "2027-02-30" }, { date: "2027-13-01" }, { date: "2020-01-01" }, { date: "" }, { firstSlot: 0 }, { lastSlot: 6 }, { firstSlot: 3, lastSlot: 1 }, { firstSlot: 1.5 }, { role: "ADMINISTRATOR" }, { isVisibleToStudents: false }, { limit: 101 }]) {
        assert.equal((await get({ ...query, ...changes })).status, 400, JSON.stringify(changes));
      }
      assert.equal((await get({ firstSlot: 1, lastSlot: 1 })).status, 400);
    });
    await test("Published lecture excludes H1 but not H10; empty seats do not make a room free", async () => {
      await CourseOffering.updateOne({ _id: f.offerings.offA.id }, { $set: { "groups.0.assignedStudentCount": 0 } }, { runValidators: true });
      const res = await get({ ...query, limit: 100 });
      const all = [...res.body.rooms];
      for (let page = 2; (page - 1) * 100 < res.body.total; page++) all.push(...(await get({ ...query, page })).body.rooms);
      assert(!all.some((r) => r.code === "H1")); assert(all.some((r) => r.code === "H10"));
    });
    await test("Case-insensitive tutorial room matching and multi-slot exclusion", async () => {
      const single = await get({ ...query, building: "C", section: 2 });
      assert(single.body.rooms.some((r) => r.code === "C2.101"));
      const multi = await get({ ...query, lastSlot: 2, building: "C", section: 2 });
      assert(!multi.body.rooms.some((r) => r.code === "C2.101"));
    });
    await test("Draft/unpublished/cancelled classes do not occupy rooms", async () => {
      for (const publicationStatus of ["DRAFT", "UNPUBLISHED", "CANCELLED"]) {
        await CourseOffering.findByIdAndUpdate(f.offerings.offT.id, { publicationStatus }, { runValidators: true });
        assert((await get({ ...query, firstSlot: 2, lastSlot: 2, building: "C" })).body.rooms.some((r) => r.code === "C2.101"));
      }
      await CourseOffering.findByIdAndUpdate(f.offerings.offT.id, { publicationStatus: "PUBLISHED" }, { runValidators: true });
    });
    await test("Biweekly lectures conservatively block successive weeks", async () => {
      await CourseOffering.updateOne({ _id: f.offerings.offA.id }, { $set: { "groups.0.frequency": "BIWEEKLY" } }, { runValidators: true });
      const week2 = new Date(`${query.date}T00:00:00Z`); week2.setUTCDate(week2.getUTCDate() + 7);
      for (const date of [query.date, week2.toISOString().slice(0, 10)]) {
        const result = await get({ ...query, date });
        const rooms = [...result.body.rooms];
        for (let page = 2; (page - 1) * 100 < result.body.total; page++) rooms.push(...(await get({ ...query, date, page })).body.rooms);
        assert(!rooms.some((r) => r.code === "H1"));
      }
    });
    await test("Published bachelor meetings match annotated room codes", async () => {
      const project = await BachelorProject.create({ code: "BP-999", title: "Room availability project", description: "Isolated room availability fixture", majors: ["CS"], supervisor: { fullName: "Test Supervisor" } });
      const bachelor = await BachelorOffering.create({ bachelorProject: project.id, academicTerm: f.term.id, publicationStatus: "PUBLISHED", meetings: [{ day: "MONDAY", startTime: "08:15", endTime: "09:45", location: "Meeting in c7.101" }] });
      assert(!(await get({ ...query, building: "C", section: 7 })).body.rooms.some((r) => r.code === "C7.101 CAD LAB"));
      bachelor.publicationStatus = "DRAFT"; await bachelor.save();
      assert((await get({ ...query, building: "C", section: 7 })).body.rooms.some((r) => r.code === "C7.101 CAD LAB"));
    });
    await test("Teaching end date is included; later dates are free", async () => {
      const before = f.term.teachingEndDate;
      await AcademicTerm.findByIdAndUpdate(f.term.id, { teachingEndDate: new Date(`${query.date}T00:00:00Z`) }, { runValidators: true });
      assert(!(await get({ ...query, firstSlot: 2, lastSlot: 2, building: "C", section: 2 })).body.rooms.some((r) => r.code === "C2.101"));
      const next = new Date(`${query.date}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 7);
      assert((await get({ ...query, date: next.toISOString().slice(0, 10), firstSlot: 2, lastSlot: 2, building: "C", section: 2 })).body.rooms.some((r) => r.code === "C2.101"));
      await AcademicTerm.findByIdAndUpdate(f.term.id, { teachingEndDate: before }, { runValidators: true });
    });
    await test("Pagination totals and building/floor filters", async () => {
      const a = await get({ ...query, limit: 5 }); const b = await get({ ...query, limit: 5, page: 2 });
      assert.equal(a.body.rooms.length, 5); assert.equal(a.body.total, b.body.total);
      assert(!a.body.rooms.some((r) => b.body.rooms.some((s) => s._id === r._id)));
      const filtered = await get({ ...query, building: "b", section: 2, floor: 2 });
      assert(filtered.body.rooms.length > 0); assert(filtered.body.rooms.every((r) => r.building === "B" && r.section === 2 && r.floor === 2));
    });
    await test("Mongoose rejects empty room codes and duplicate normalized names", async () => {
      await assert.rejects(new Room({ code: " " }).validate());
      await assert.rejects(Room.create({ code: "b2.202" }), (err) => err.code === 11000);
    });
    await test("Inactive accounts cannot search", async () => {
      await User.findByIdAndUpdate(f.viewers.student1.id, { accountStatus: "INACTIVE" });
      assert.equal((await get()).status, 403);
      await User.findByIdAndUpdate(f.viewers.student1.id, { accountStatus: "ACTIVE" });
    });
    await test("Metadata defaultSearch picks next upcoming slot or tomorrow Slot 1", async () => {
      assert.deepEqual(nextSearchWindow({ date: "2026-12-03", time: "07:30" }), { date: "2026-12-03", firstSlot: 1, lastSlot: 1 });
      assert.deepEqual(nextSearchWindow({ date: "2026-12-03", time: "08:15" }), { date: "2026-12-03", firstSlot: 2, lastSlot: 2 });
      assert.deepEqual(nextSearchWindow({ date: "2026-12-03", time: "15:44" }), { date: "2026-12-03", firstSlot: 5, lastSlot: 5 });
      assert.deepEqual(nextSearchWindow({ date: "2026-12-03", time: "15:45" }), { date: "2026-12-04", firstSlot: 1, lastSlot: 1 });
      assert.deepEqual(nextSearchWindow({ date: "2026-12-31", time: "20:00" }), { date: "2027-01-01", firstSlot: 1, lastSlot: 1 });
      const metaRes = await request(app).get("/api/rooms/metadata").set("Authorization", auth("student1"));
      assert.equal(metaRes.status, 200);
      assert(metaRes.body.defaultSearch);
      const availRes = await get(metaRes.body.defaultSearch, "student1");
      assert.equal(availRes.status, 200);
      assert(availRes.body.total > 0);
    });
    await test("Room-name search matches case-insensitively, escapes regex characters, and enforces max length", async () => {
      const byPartial = await get({ ...query, search: "b2.20" });
      assert.equal(byPartial.status, 200);
      assert(byPartial.body.rooms.length > 0);
      assert(byPartial.body.rooms.every((r) => r.code.includes("B2.20")));

      const byLabel = await get({ ...query, search: "cad lab" });
      assert.equal(byLabel.status, 200);
      assert(byLabel.body.rooms.some((r) => r.code === "C7.101 CAD LAB"));

      // Regex characters like .* must be treated literally, not as wildcards
      const regexSafe = await get({ ...query, search: ".*" });
      assert.equal(regexSafe.status, 200);
      assert.equal(regexSafe.body.total, 0);

      // Admin catalogue search by room name
      const adminSearch = await request(app).get("/api/rooms").query({ search: "H10" }).set("Authorization", auth("admin"));
      assert.equal(adminSearch.status, 200);
      assert(adminSearch.body.rooms.some((r) => r.code === "H10"));

      // Overlong search rejected by Joi
      const tooLong = await get({ ...query, search: "A".repeat(101) });
      assert.equal(tooLong.status, 400);
    });
    console.log(`${count} backend test groups passed.`);
    if (process.argv.includes("--ui")) {
      const server = app.listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      try {
        const { runRoomUiTests } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testRoomsUi.mjs")));
        await runRoomUiTests({ origin: `http://127.0.0.1:${server.address().port}`, users: Object.fromEntries(Object.entries(f.viewers).map(([key, user]) => [key, { ...user, token: bearer(user).slice(7) }])), date: query.date });
      } finally { await new Promise((resolve) => server.close(resolve)); }
    }
  } finally { await stopDb(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
