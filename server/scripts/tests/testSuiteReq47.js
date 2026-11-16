const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const Schedule = require("../../src/models/Schedule");
const CourseOffering = require("../../src/models/CourseOffering");
const BachelorOffering = require("../../src/models/BachelorOffering");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const User = require("../../src/models/User");
const { validateStandardScheduleTemplateData } = require("../../src/validators/standardScheduleValidator");
const { compareSlotChangeRequest } = require("../../src/services/slotComparisonService");
const { overlaps, timeToMinutes } = require("../../src/utils/timetable");

const id = (number) => number.toString(16).padStart(24, "0");
const viewer = { id: id(1), role: "COORDINATOR" };
const query = (value) => ({
  lean: async () => value, populate() { return this; }, select() { return this; },
  sort() { return this; }, limit() { return this; },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});
const row = (number, day, overrides = {}) => ({
  _id: id(100 + number), type: "LECTURE", major: "CS", groupNumber: number,
  day, startTime: "08:30", endTime: "10:00", room: "H1",
  maximumCapacity: 10, assignedStudentCount: 3, ...overrides,
});
const makeFixture = () => ({
  request: {
    _id: id(2), student: id(3), schedule: id(4), course: id(5), componentType: "LECTURE",
    currentSlot: { courseOffering: id(6), groupNumber: 1, day: "MONDAY", startTime: "08:30", endTime: "10:00", room: "H1" },
    requestedReplacementSlot: { courseOffering: id(6), groupNumber: 2 },
  },
  student: { _id: id(3), major: "CS", studyGroup: "1", studentId: "61-10001", user: { fullName: "Test Student" } },
  schedule: { _id: id(4), student: id(3), academicTerm: id(7), version: 2, entries: [
    { course: id(5), courseOffering: id(6), lectureGroupNumber: 1 },
    { course: id(8), courseOffering: id(9), lectureGroupNumber: 1 },
  ] },
  offerings: [
    { _id: id(6), academicTerm: id(7), publicationStatus: "PUBLISHED", course: { _id: id(5), code: "CSEN501", name: "First", lectureHours: 2 }, groups: [
      row(1, "MONDAY"), row(2, "TUESDAY"), row(3, "WEDNESDAY", { assignedStudentCount: 10 }),
      row(4, "THURSDAY"), row(5, "MONDAY"), row(6, "FRIDAY", { major: "DMET" }),
      row(7, "THURSDAY", { startTime: "10:00", endTime: "11:30" }),
    ] },
    { _id: id(9), academicTerm: id(7), course: { _id: id(8), code: "CSEN502" }, groups: [row(1, "THURSDAY")] },
  ],
  advisor: { _id: id(10) }, assignment: { student: id(3) }, bachelor: null,
});

const main = async () => {
  const originals = [];
  let fixture;
  let authenticatedRole = "COORDINATOR";
  const stub = (model, method, fn) => { originals.push([model, method, model[method]]); model[method] = fn; };
  stub(SlotChangeRequest, "findById", () => query(fixture.request));
  stub(User, "findById", () => query({ role: authenticatedRole, accountStatus: "ACTIVE" }));
  stub(Student, "findById", () => query(fixture.student));
  stub(Schedule, "findById", () => query(fixture.schedule));
  stub(CourseOffering, "find", () => query(fixture.offerings));
  stub(BachelorOffering, "findById", () => query(fixture.bachelor));
  stub(Advisor, "findOne", (filter) => {
    assert.equal(filter.user, viewer.id); return query(fixture.advisor);
  });
  stub(AdvisorAssignment, "findOne", (filter) => {
    assert.equal(filter.status, "ACTIVE"); assert.equal(filter.student, id(3));
    return query(fixture.assignment);
  });
  stub(AdvisorAssignment, "find", () => query([{ student: id(3) }]));
  stub(Advisor, "find", () => query([]));
  stub(Course, "find", () => query([]));
  stub(Course, "findById", async (courseId) => fixture.offerings.find((offering) => offering.course._id === String(courseId))?.course);
  stub(CourseOffering, "findById", async (offeringId) => fixture.offerings.find((offering) => offering._id === String(offeringId)));
  stub(AcademicTerm, "findById", async () => ({ _id: id(7), season: "WINTER" }));
  stub(StandardScheduleTemplate, "find", () => query([]));
  stub(SlotChangeRequest, "distinct", async () => []);
  stub(SlotChangeRequest, "find", (filter) => {
    assert.deepEqual(filter.student.$in, [id(3)]);
    return query([fixture.request]);
  });
  let passed = 0;
  const test = async (name, run) => {
    fixture = makeFixture();
    await run(); passed += 1; console.log(`PASS ${name}`);
  };
  const compare = () => compareSlotChangeRequest(viewer, id(2));
  const rejects = (status, call = compare) => assert.rejects(call, (error) => error.status === status);
  const oldSecret = process.env.JWT_SECRET;
  let server;
  try {
    await test("live current slot, sorted major-specific alternatives, seats, requested marker and no writes", async () => {
      const before = JSON.stringify(fixture);
      const result = await compare();
      assert.equal(result.current.groupNumber, 1);
      assert.equal(result.current.remainingSeats, 7);
      assert.equal(result.snapshotChanged, false);
      assert.deepEqual(result.alternatives.map((group) => group.groupNumber), [2, 3, 4, 5, 7]);
      assert.equal(result.alternatives[0].isRequested, true);
      assert.equal(result.alternatives[0].available, true);
      assert.equal(result.alternatives[1].remainingSeats, 0);
      assert.equal(result.alternatives[1].available, false);
      assert.equal(result.alternatives[2].clashes[0].courseCode, "CSEN502");
      assert.equal(result.alternatives[2].available, false);
      assert.equal(result.alternatives[3].clashes.length, 0); // old component excluded
      assert.equal(result.alternatives[4].clashes.length, 0); // adjacent times
      assert.equal(JSON.stringify(fixture), before);
    });
    await test("every meeting is checked and group capacity uses its smallest remaining count", async () => {
      fixture.offerings[0].groups.push(row(2, "THURSDAY", { _id: id(201), assignedStudentCount: 9 }));
      const candidate = (await compare()).alternatives[0];
      assert.equal(candidate.slots.length, 2); assert.equal(candidate.remainingSeats, 1);
      assert.equal(candidate.clashes.length, 1); assert.equal(candidate.available, false);
    });
    await test("zero-capacity groups remain visible as full", async () => {
      fixture.offerings[0].groups[1].maximumCapacity = 0;
      fixture.offerings[0].groups[1].assignedStudentCount = 0;
      assert.equal((await compare()).alternatives[0].remainingSeats, 0);
    });
    await test("stale snapshot is flagged while current assignment comes from live schedule", async () => {
      fixture.schedule.entries[0].lectureGroupNumber = 2;
      const result = await compare(); assert.equal(result.current.groupNumber, 2); assert.equal(result.snapshotChanged, true);
    });
    await test("unpublished offerings cannot supply available alternatives", async () => {
      fixture.offerings[0].publicationStatus = "UNPUBLISHED";
      assert.ok((await compare()).alternatives.every((group) => !group.available && group.restrictions.length));
    });
    await test("empty alternatives is an intentional successful response", async () => {
      fixture.offerings[0].groups = [fixture.offerings[0].groups[0]];
      assert.deepEqual((await compare()).alternatives, []);
    });
    await test("active advisor assignment and JWT id are checked", async () => {
      assert.equal((await compareSlotChangeRequest({ ...viewer, role: "ADVISOR" }, id(2))).requestId, id(2));
      fixture.assignment = null;
      await rejects(403, () => compareSlotChangeRequest({ ...viewer, role: "ADVISOR" }, id(2)));
      fixture.advisor = null;
      await rejects(403, () => compareSlotChangeRequest({ ...viewer, role: "ADVISOR" }, id(2)));
    });
    await test("student, administrator, anonymous and missing identity are forbidden", async () => {
      for (const user of [null, { role: "ADVISOR" }, { ...viewer, role: "STUDENT" }, { ...viewer, role: "ADMINISTRATOR" }]) {
        await rejects(403, () => compareSlotChangeRequest(user, id(2)));
      }
    });
    await test("malformed request ID rejected", () => rejects(400, () => compareSlotChangeRequest(viewer, "bad")));
    await test("missing request", () => { fixture.request = null; return rejects(404); });
    await test("missing student", () => { fixture.student = null; return rejects(404); });
    await test("missing schedule", () => { fixture.schedule = null; return rejects(409); });
    await test("cross-student schedule reference", () => { fixture.schedule.student = id(99); return rejects(409); });
    await test("removed course", () => { fixture.schedule.entries.shift(); return rejects(409); });
    await test("missing selected group", () => { fixture.schedule.entries[0].lectureGroupNumber = 99; return rejects(409); });
    await test("missing offering prevents a false clash-free result", () => { fixture.offerings.pop(); return rejects(409); });
    await test("missing catalogue course", () => { fixture.offerings[1].course = null; return rejects(409); });
    await test("wrong-term offering", () => { fixture.offerings[1].academicTerm = id(99); return rejects(409); });
    await test("wrong-course offering", () => { fixture.offerings[1].course._id = id(99); return rejects(409); });
    await test("a tutorial in another lecture group and an unpaired lab do not block a slot change", async () => {
      fixture.request.componentType = "TUTORIAL";
      fixture.schedule.entries[0].tutorialGroupNumber = 1;
      fixture.schedule.entries[0].labGroupNumber = 1;
      fixture.offerings[0].course.tutorialHours = 2;
      fixture.offerings[0].groups.push(
        row(1, "FRIDAY", { _id: id(210), type: "TUTORIAL", lectureGroupNumber: 1 }),
        row(2, "SATURDAY", { _id: id(211), type: "TUTORIAL", lectureGroupNumber: 2 }),
        row(1, "SUNDAY", { _id: id(212), type: "LAB" })
      );
      const candidate = (await compare()).alternatives[0];
      assert.deepEqual(candidate.restrictions, []); assert.equal(candidate.available, true);
    });
    await test("lecture change can retain a tutorial from a different lecture group", async () => {
      fixture.schedule.entries[0].tutorialGroupNumber = 1;
      fixture.offerings[0].groups.push(row(1, "FRIDAY", { type: "TUTORIAL", lectureGroupNumber: 1 }));
      assert.equal((await compare()).alternatives[0].available, true);
    });
    await test("lab change can use a group number different from the retained tutorial", async () => {
      fixture.request.componentType = "LAB";
      fixture.schedule.entries[0].labGroupNumber = 1;
      fixture.schedule.entries[0].tutorialGroupNumber = 1;
      fixture.offerings[0].groups.push(row(1, "FRIDAY", { type: "TUTORIAL", lectureGroupNumber: 1 }),
        row(1, "SUNDAY", { type: "LAB" }), row(2, "SATURDAY", { type: "LAB" }));
      assert.equal((await compare()).alternatives[0].available, true);
    });
    await test("incomplete and internally overlapping groups are unavailable", async () => {
      fixture.offerings[0].course.lectureHours = 4;
      assert.match((await compare()).alternatives[0].restrictions[0], /required meetings/);
      fixture.offerings[0].groups.push(row(2, "TUESDAY", { _id: id(220) }));
      assert.equal((await compare()).alternatives[0].clashes.length, 1);
    });
    await test("bachelor meetings participate in clash detection", async () => {
      fixture.schedule.bachelorProject = { offering: id(20) };
      fixture.bachelor = { academicTerm: id(7), meetings: [{ day: "TUESDAY", startTime: "08:30", endTime: "10:00" }] };
      assert.equal((await compare()).alternatives[0].clashes[0].courseCode, "Bachelor project");
      fixture.bachelor = null; await rejects(409);
    });
    await test("shared timetable overlap regression includes containment and adjacent boundaries", () => {
      assert.equal(timeToMinutes("08:30"), 510); assert.equal(timeToMinutes("bad"), null);
      assert.equal(overlaps({ start: 510, end: 600 }, { start: 600, end: 690 }), false);
      assert.equal(overlaps({ start: 510, end: 690 }, { start: 550, end: 600 }), true);
    });
    await test("standard-template validator retains success, clash rejection and adjacent-slot behavior", async () => {
      for (const offering of fixture.offerings) {
        offering.publicationStatus = "PUBLISHED";
        offering.eligibleGroups = [{ major: "CS", semester: 7, studyGroup: "1" }];
        offering.groups = [offering.groups[0]];
        Object.assign(offering.course, { lectureHours: 2, tutorialHours: 0, labHours: 0, creditHours: 2 });
      }
      const payload = { academicTerm: id(7), major: "CS", semester: 7, groupNumber: 1,
        publicationStatus: "PUBLISHED", courses: fixture.schedule.entries };
      assert.equal((await validateStandardScheduleTemplateData(payload)).registeredCreditHours, 4);
      fixture.offerings[1].groups[0].day = "MONDAY";
      await assert.rejects(() => validateStandardScheduleTemplateData(payload), /Schedule clash/);
      Object.assign(fixture.offerings[1].groups[0], { startTime: "10:00", endTime: "11:30" });
      assert.equal((await validateStandardScheduleTemplateData(payload)).registeredCreditHours, 4);
    });

    process.env.JWT_SECRET = "req47-isolated-test-secret";
    const app = express();
    app.use("/api/slot-change-requests", require("../../src/routes/slotChangeRoutes"));
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const url = `http://127.0.0.1:${server.address().port}/api/slot-change-requests`;
    const get = (path, user) => { authenticatedRole = user?.role || "COORDINATOR"; return fetch(`${url}/${path}/comparison`, {
      headers: user ? { Authorization: `Bearer ${jwt.sign(user, process.env.JWT_SECRET)}` } : {},
    }); };
    await test("HTTP route enforces authentication, roles, Joi, controller and response contract", async () => {
      assert.equal((await get(id(2))).status, 401);
      assert.equal((await get(id(2), { ...viewer, role: "STUDENT" })).status, 403);
      assert.equal((await get(id(2), { ...viewer, role: "ADMINISTRATOR" })).status, 403);
      const invalid = await get("invalid", viewer); assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).errors[0].field, "requestId");
      for (const role of ["ADVISOR", "COORDINATOR"]) {
        const result = await get(id(2), { ...viewer, role });
        assert.equal(result.status, 200); assert.equal((await result.json()).current.groupNumber, 1);
      }
      fixture.assignment = null;
      assert.equal((await get(id(2), { ...viewer, role: "ADVISOR" })).status, 403);
      fixture.request = null;
      assert.equal((await get(id(2), viewer)).status, 404);
    });
    await test("request-list regression uses JWT id and cannot override viewer through query parameters", async () => {
      authenticatedRole = "ADVISOR";
      const response = await fetch(`${url}?user=intruder`, {
        headers: { Authorization: `Bearer ${jwt.sign({ ...viewer, role: "ADVISOR" }, process.env.JWT_SECRET)}` },
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).count, 1);
    });
    console.log(`Requirement 47: ${passed} tests passed (isolated model fixtures; no database connection).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const [model, method, original] of originals) model[method] = original;
    if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  }
};
main().catch((error) => { console.error(error); process.exitCode = 1; });
