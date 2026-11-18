// Real HTTP/MongoDB regression: lecture changes must not hide retained tutorials.
const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed, counts, createRunner, models } = require("./helpers/slotChangeTestDb");
const { Schedule, CourseOffering } = models;
const BASE = "/api/slot-change-requests";

(async () => {
  const { test, finish } = createRunner("Lecture change retains tutorial");
  await startDb();
  const app = buildApp();
  const call = (method, path, viewer, body) => {
    const req = request(app)[method](path).set("Authorization", bearer(viewer));
    return body ? req.send(body) : req;
  };
  let f;
  const prepare = async () => {
    f = await seed();
    const offering = await CourseOffering.findById(f.offerings.offT._id);
    offering.groups.push({ type: "LAB", major: "CS", groupNumber: 1, day: "WEDNESDAY",
      startTime: "10:00", endTime: "11:30", room: "c2.103", maximumCapacity: 10, assignedStudentCount: 5 });
    await offering.save();
    await models.Course.updateOne({ _id: f.courses.cT._id }, { $set: { labHours: 2, creditHours: 6 } }, { runValidators: true });
    await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: {
      "entries.2.tutorialGroupNumber": 2, "entries.2.labGroupNumber": 1, "entries.2.creditHours": 6,
      registeredCreditHours: 18,
    } }, { runValidators: true });
  };
  const submit = async () => {
    const res = await call("post", BASE, f.viewers.student1, {
      course: String(f.courses.cT._id), componentType: "LECTURE",
      currentSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 1, day: "SATURDAY",
        startTime: "08:15", endTime: "09:45", room: "H3" },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.request.id;
  };
  const decision = { decision: "APPROVED" };
  const assertActivities = (res, lectureNumber) => {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const rows = res.body.weeklyActivities.filter((row) => row.courseId === String(f.courses.cT._id));
    assert.deepEqual(rows.map((row) => `${row.type}:${row.groupNumber}`).sort(),
      [`LECTURE:${lectureNumber}`, "TUTORIAL:2", "LAB:1"].sort());
    assert.ok(rows.some((row) => row.type === "TUTORIAL" && row.day === "SUNDAY" && row.startTime === "11:45"));
  };
  try {
    await prepare();
    let id;
    await test("Lecture 1 + Tutorial 2 + Lab 1 are visible before the request", async () => {
      assertActivities(await call("get", "/api/schedules/me/current", f.viewers.student1), 1);
      id = await submit();
    });
    await test("approval changes only lecture assignment and lecture seat counts", async () => {
      const res = await call("patch", `${BASE}/${id}/decide`, f.viewers.advisor, { ...decision,
        replacementSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 2 } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const saved = await Schedule.findById(f.schedules.sch1._id).lean();
      assert.equal(saved.entries[2].lectureGroupNumber, 2);
      assert.equal(saved.entries[2].tutorialGroupNumber, 2);
      assert.equal(saved.entries[2].labGroupNumber, 1);
      assert.equal(saved.status, "READY_FOR_STUDENT_REVIEW");
      assert.deepEqual(await counts(f.offerings.offT._id, "LECTURE", 1), [4]);
      assert.deepEqual(await counts(f.offerings.offT._id, "LECTURE", 2), [6]);
      assert.deepEqual(await counts(f.offerings.offT._id, "TUTORIAL", 2), [5]);
      assert.deepEqual(await counts(f.offerings.offT._id, "LAB", 1), [5]);
      assert.equal((await Schedule.findById(f.schedules.sch2._id)).entries[2].lectureGroupNumber, 1);
    });
    await test("student and staff weekly views retain Tutorial 2 after moving to Lecture 2", async () => {
      assertActivities(await call("get", "/api/schedules/me/current", f.viewers.student1), 2);
      assertActivities(await call("get", `/api/schedules/${f.students.s1.studentId}/current`, f.viewers.coordinator), 2);
    });
    await test("course details retain the assigned tutorial and lab after lecture approval", async () => {
      const res = await call("get", `/api/schedules/me/courses/${f.courses.cT._id}`, f.viewers.student1);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.lectures.map((row) => row.groupNumber), [2]);
      assert.deepEqual(res.body.tutorials.map((row) => row.groupNumber), [2]);
      assert.deepEqual(res.body.labs.map((row) => row.groupNumber), [1]);
    });
    await test("processing preserves the mixed groups and the processed timetable still displays them", async () => {
      const res = await call("post", `/api/advising-students/${f.students.s1.studentId}/schedule/process`,
        f.viewers.coordinator, { academicTerm: String(f.term._id), version: 2 });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assertActivities(await call("get", "/api/schedules/me/current", f.viewers.student1), 2);
      const pdf = await call("get", "/api/schedules/me/current/pdf", f.viewers.student1);
      assert.equal(pdf.status, 200);
      assert.match(pdf.headers["content-type"], /application\/pdf/);
    });
    await test("a replacement lecture overlapping the retained tutorial is still refused", async () => {
      await prepare();
      const offering = await CourseOffering.findById(f.offerings.offT._id);
      const lecture = offering.groups.find((row) => row.type === "LECTURE" && row.groupNumber === 2);
      Object.assign(lecture, { day: "SUNDAY", startTime: "11:45", endTime: "13:15" });
      await offering.save();
      const pending = await submit();
      const comparison = await call("get", `${BASE}/${pending}/comparison`, f.viewers.advisor);
      assert.equal(comparison.status, 200);
      const alternative = comparison.body.alternatives.find((row) => row.groupNumber === 2);
      assert.equal(alternative.available, false);
      assert.ok(alternative.clashes.some((clash) => clash.componentType === "TUTORIAL" && clash.groupNumber === 2));
      const res = await call("patch", `${BASE}/${pending}/decide`, f.viewers.advisor, { ...decision,
        replacementSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 2 } });
      assert.equal(res.status, 409);
      assertActivities(await call("get", "/api/schedules/me/current", f.viewers.student1), 1);
      assert.deepEqual(await counts(f.offerings.offT._id, "LECTURE", 1), [5]);
      assert.deepEqual(await counts(f.offerings.offT._id, "LECTURE", 2), [5]);
    });
    await test("a tutorial moved across lecture groups is also visible without moving the lecture", async () => {
      await prepare();
      const created = await call("post", BASE, f.viewers.student1, {
        course: String(f.courses.cT._id), componentType: "TUTORIAL",
        currentSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 2, day: "SUNDAY",
          startTime: "11:45", endTime: "13:15", room: "c2.102" },
      });
      assert.equal(created.status, 201);
      const approved = await call("patch", `${BASE}/${created.body.request.id}/decide`, f.viewers.advisor, {
        decision: "APPROVED", replacementSlot: { courseOffering: String(f.offerings.offT._id), groupNumber: 3 },
      });
      assert.equal(approved.status, 200, JSON.stringify(approved.body));
      const displayed = await call("get", "/api/schedules/me/current", f.viewers.student1);
      assert.equal(displayed.status, 200);
      const rows = displayed.body.weeklyActivities.filter((row) => row.courseId === String(f.courses.cT._id));
      assert.deepEqual(rows.map((row) => `${row.type}:${row.groupNumber}`).sort(), ["LECTURE:1", "TUTORIAL:3", "LAB:1"].sort());
    });
    await test("valid standard schedules still display their lecture-linked tutorial", async () => {
      await prepare();
      const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
      const schedule = await Schedule.findById(f.schedules.sch1._id);
      const template = await StandardScheduleTemplate.create({
        academicTerm: f.term._id, major: "CS", semester: 5, groupNumber: 1, studyGroup: "1",
        courses: schedule.entries.map((row) => row.toObject()), registeredCreditHours: 18,
      });
      schedule.scheduleType = "STANDARD";
      schedule.standardScheduleTemplate = template._id;
      schedule.status = "PROCESSED";
      await schedule.save();
      assertActivities(await call("get", "/api/schedules/me/current", f.viewers.student1), 1);
      const res = await call("get", `/api/schedules/me/courses/${f.courses.cT._id}`, f.viewers.student1);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.tutorials.map((row) => row.groupNumber), [2]);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
