const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const Room = require("../../src/models/Room");
const RoomReservation = require("../../src/models/RoomReservation");
const RoomClosure = require("../../src/models/RoomClosure");
const RoomOccupancy = require("../../src/models/RoomOccupancy");
const Notification = require("../../src/models/Notification");
const BachelorProject = require("../../src/models/BachelorProject");
const BachelorOffering = require("../../src/models/BachelorOffering");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const { importRooms, cairoNow } = require("../../src/services/roomService");

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
};

const nextWeekday = (targetUtcDay) => {
  const d = new Date(`${cairoNow().date}T00:00:00.000Z`);
  const diff = (targetUtcDay - d.getUTCDay() + 7) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
};

(async () => {
  await startDb();
  try {
    const f = await seed();
    await Promise.all([
      Room.syncIndexes(),
      RoomReservation.syncIndexes(),
      RoomClosure.syncIndexes(),
      RoomOccupancy.syncIndexes(),
    ]);
    await importRooms();

    const app = buildApp();
    const auth = (role) => bearer(f.viewers[role]);
    const monday = nextWeekday(1); // Monday
    const tuesday = nextWeekday(2); // Tuesday
    const wednesday = nextWeekday(3); // Wednesday

    const roomB202 = await Room.findOne({ code: "B2.202" });
    const roomB207 = await Room.findOne({ code: "B2.207" });
    const roomH2 = await Room.findOne({ code: "H2" });
    const roomLab = await Room.findOne({ code: "C7.101 CAD LAB" });
    assert(roomB202 && roomB207 && roomH2 && roomLab, "Expected seeded rooms to exist");

    await test("Seeded rooms infer roomType, capacity, isBookable, allowedDays, and allowedSlots", async () => {
      assert.equal(roomH2.roomType, "LECTURE_HALL");
      assert.equal(roomH2.capacity, 100);
      assert.equal(roomLab.roomType, "LAB");
      assert.equal(roomLab.capacity, 25);
      assert.equal(roomB202.roomType, "CLASSROOM");
      assert.equal(roomB202.capacity, 30);
      assert.equal(roomB202.isBookable, true);
      assert.equal(roomB202.allowedSlots.length, 5);
    });

    await test("Admin updates extended room settings; invalid updates and null capacity while bookable rejected", async () => {
      const ok = await request(app)
        .patch(`/api/rooms/${roomB207._id}`)
        .set("Authorization", auth("admin"))
        .send({ roomType: "MEETING_ROOM", capacity: 12, isBookable: true, allowedDays: ["MONDAY", "TUESDAY"], allowedSlots: [1, 2, 3] });
      assert.equal(ok.status, 200);
      assert.equal(ok.body.room.roomType, "MEETING_ROOM");
      assert.equal(ok.body.room.capacity, 12);
      assert.deepEqual(ok.body.room.allowedDays, ["MONDAY", "TUESDAY"]);
      assert.deepEqual(ok.body.room.allowedSlots, [1, 2, 3]);

      for (const bad of [
        { capacity: null }, // still bookable
        { capacity: 0 },
        { capacity: "15" },
        { roomType: "GYM" },
        { allowedDays: ["MONDAY", "MONDAY"] },
        { allowedSlots: [1, 6] },
        { isBookable: "true" },
      ]) {
        const res = await request(app).patch(`/api/rooms/${roomB207._id}`).set("Authorization", auth("admin")).send(bad);
        assert.equal(res.status, 400, JSON.stringify(bad));
      }

      // Disabling bookable allows null capacity
      const disable = await request(app)
        .patch(`/api/rooms/${roomB207._id}`)
        .set("Authorization", auth("admin"))
        .send({ isBookable: false, capacity: null });
      assert.equal(disable.status, 200);

      // Re-enable with capacity 12
      const reenable = await request(app)
        .patch(`/api/rooms/${roomB207._id}`)
        .set("Authorization", auth("admin"))
        .send({ isBookable: true, capacity: 12 });
      assert.equal(reenable.status, 200);
    });

    await test("Availability enforces attendeeCount, roomType, allowedDays, allowedSlots, and isBookable", async () => {
      // B2.207 has capacity 12, MEETING_ROOM, MONDAY/TUESDAY, slots 1-3
      const match = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("student1"))
        .query({ date: monday, firstSlot: 1, lastSlot: 2, attendeeCount: 10, roomType: "MEETING_ROOM", limit: 100 });
      assert.equal(match.status, 200);
      assert(match.body.rooms.some((r) => r.code === "B2.207" && r.availabilityStatus === "Available to request"));

      const tooMany = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("student1"))
        .query({ date: monday, firstSlot: 1, lastSlot: 2, attendeeCount: 13, roomType: "MEETING_ROOM", limit: 100 });
      assert(!tooMany.body.rooms.some((r) => r.code === "B2.207"));

      const wrongDay = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("student1"))
        .query({ date: wednesday, firstSlot: 1, lastSlot: 1, roomType: "MEETING_ROOM", limit: 100 });
      assert(!wrongDay.body.rooms.some((r) => r.code === "B2.207"));

      const wrongSlot = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("student1"))
        .query({ date: monday, firstSlot: 4, lastSlot: 4, roomType: "MEETING_ROOM", limit: 100 });
      assert(!wrongSlot.body.rooms.some((r) => r.code === "B2.207"));
    });

    await test("Joi and business validation reject invalid reservation submissions and spoofed fields", async () => {
      for (const bad of [
        { roomId: "bad", date: monday, firstSlot: 1, lastSlot: 1, attendeeCount: 5, purpose: "Study group" },
        { roomId: String(roomB202._id), date: "2020-01-01", firstSlot: 1, lastSlot: 1, attendeeCount: 5, purpose: "Study group" },
        { roomId: String(roomB202._id), date: monday, firstSlot: 3, lastSlot: 1, attendeeCount: 5, purpose: "Study group" },
        { roomId: String(roomB202._id), date: monday, firstSlot: 1, lastSlot: 1, attendeeCount: 5, purpose: "Hi" },
        { roomId: String(roomB202._id), date: monday, firstSlot: 1, lastSlot: 1, attendeeCount: 5, purpose: "Study group", status: "APPROVED" },
        { roomId: String(roomB202._id), date: monday, firstSlot: 1, lastSlot: 1, attendeeCount: 5, purpose: "Study group", requester: String(f.viewers.admin.id) },
      ]) {
        const res = await request(app).post("/api/room-reservations").set("Authorization", auth("student1")).send(bad);
        assert.equal(res.status, 400, JSON.stringify(bad));
      }

      // Attendee count > capacity
      const overCap = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("student1"))
        .send({ roomId: String(roomB207._id), date: monday, firstSlot: 1, lastSlot: 1, attendeeCount: 20, purpose: "Large workshop" });
      assert.equal(overCap.status, 400);

      // Disallowed day
      const badDay = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("student1"))
        .send({ roomId: String(roomB207._id), date: wednesday, firstSlot: 1, lastSlot: 1, attendeeCount: 5, purpose: "Midweek sync" });
      assert.equal(badDay.status, 409);

      // Occupied by published lecture (H1 on Monday Slot 1)
      const roomH1 = await Room.findOne({ code: "H1" });
      const classOccupied = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("student1"))
        .send({ roomId: String(roomH1._id), date: monday, firstSlot: 1, lastSlot: 1, attendeeCount: 20, purpose: "Club talk" });
      assert.equal(classOccupied.status, 409);
    });

    await test("Multiple users may submit pending requests for the same slot; room stays unreserved until approval and staff are notified", async () => {
      const beforeNotifs = await Notification.countDocuments({ type: "ROOM_RESERVATION_SUBMITTED" });
      const r1 = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("student1"))
        .send({ roomId: String(roomB202._id), date: monday, firstSlot: 1, lastSlot: 2, attendeeCount: 10, purpose: "Graduation project review" });
      assert.equal(r1.status, 201);
      assert.equal(r1.body.reservation.status, "PENDING");
      assert.equal(r1.body.statusNotice, "Pending approval — room not reserved");
      assert.equal(String(r1.body.reservation.requester._id), String(f.viewers.student1.id));

      const r2 = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("normal"))
        .send({ roomId: String(roomB202._id), date: monday, firstSlot: 2, lastSlot: 3, attendeeCount: 8, purpose: "Study session" });
      assert.equal(r2.status, 201);
      assert.equal(r2.body.reservation.status, "PENDING");

      // Pending does NOT block availability
      const avail = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("advisor"))
        .query({ date: monday, firstSlot: 1, lastSlot: 2, building: "B", section: 2, floor: 2 });
      assert(avail.body.rooms.some((r) => r.code === "B2.202"));
      assert.equal(await RoomOccupancy.countDocuments({ room: roomB202._id, date: monday }), 0);

      // Coordinator and admin received notifications
      const afterNotifs = await Notification.countDocuments({ type: "ROOM_RESERVATION_SUBMITTED" });
      assert(afterNotifs > beforeNotifs);

      // RBAC: students and advisors cannot view staff queue, approve, reject, or manage closures
      for (const role of ["student1", "normal", "advisor"]) {
        assert.equal((await request(app).get("/api/room-reservations").set("Authorization", auth(role))).status, 403);
        assert.equal((await request(app).post(`/api/room-reservations/${r1.body.reservation._id}/approve`).set("Authorization", auth(role)).send({})).status, 403);
        assert.equal((await request(app).post(`/api/room-reservations/${r1.body.reservation._id}/reject`).set("Authorization", auth(role)).send({ decisionNote: "No" })).status, 403);
        assert.equal((await request(app).get("/api/room-closures").set("Authorization", auth(role))).status, 403);
      }

      // Simultaneous approvals of overlapping requests (Slots 1-2 vs Slots 2-3)
      const [resA, resB] = await Promise.all([
        request(app).post(`/api/room-reservations/${r1.body.reservation._id}/approve`).set("Authorization", auth("coordinator")).send({ decisionNote: "Approved A" }),
        request(app).post(`/api/room-reservations/${r2.body.reservation._id}/approve`).set("Authorization", auth("admin")).send({ decisionNote: "Approved B" }),
      ]);
      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);

      // Multi-slot atomic rollback check: ONLY the winning reservation's 2 slots exist in RoomOccupancy
      const winner = resA.status === 200 ? r1.body.reservation._id : r2.body.reservation._id;
      const loser = resA.status === 200 ? r2.body.reservation._id : r1.body.reservation._id;
      const occupancies = await RoomOccupancy.find({ room: roomB202._id, date: monday }).lean();
      assert.equal(occupancies.length, 2);
      assert(occupancies.every((o) => String(o.sourceId) === String(winner)));

      // Availability now excludes B2.202 on slot 2 without leaking purpose/requester
      const afterAvail = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("advisor"))
        .query({ date: monday, firstSlot: 2, lastSlot: 2, building: "B", section: 2, floor: 2 });
      assert(!afterAvail.body.rooms.some((r) => r.code === "B2.202"));
      assert(!JSON.stringify(afterAvail.body).includes("Graduation project review"));

      // Staff queue marks remaining pending request as conflicting
      const staffQueue = await request(app)
        .get("/api/room-reservations")
        .set("Authorization", auth("coordinator"))
        .query({ status: "PENDING", date: monday });
      const pendingLoser = staffQueue.body.reservations.find((r) => String(r._id) === String(loser));
      assert(pendingLoser && pendingLoser.hasConflict === true);

      // Rejection requires a reason; valid reason rejects loser and notifies requester
      const badReject = await request(app)
        .post(`/api/room-reservations/${loser}/reject`)
        .set("Authorization", auth("coordinator"))
        .send({ decisionNote: "" });
      assert.equal(badReject.status, 400);

      const okReject = await request(app)
        .post(`/api/room-reservations/${loser}/reject`)
        .set("Authorization", auth("coordinator"))
        .send({ decisionNote: "Slot 2 was already approved for another request." });
      assert.equal(okReject.status, 200);
      assert.equal(okReject.body.reservation.status, "REJECTED");

      // Winner cannot be cancelled by another student (403)
      const otherCancel = await request(app)
        .post(`/api/room-reservations/${winner}/cancel`)
        .set("Authorization", auth(resA.status === 200 ? "normal" : "student1"))
        .send({ reason: "Trying to cancel someone else" });
      assert.equal(otherCancel.status, 403);

      // Staff cancellation requires a reason; once provided, releases all occupancy rows
      const staffNoReason = await request(app)
        .post(`/api/room-reservations/${winner}/cancel`)
        .set("Authorization", auth("coordinator"))
        .send({});
      assert.equal(staffNoReason.status, 400);

      const staffCancel = await request(app)
        .post(`/api/room-reservations/${winner}/cancel`)
        .set("Authorization", auth("coordinator"))
        .send({ reason: "Emergency room maintenance" });
      assert.equal(staffCancel.status, 200);
      assert.equal(staffCancel.body.reservation.status, "CANCELLED");
      assert.equal(await RoomOccupancy.countDocuments({ sourceId: winner }), 0);

      // Room is available again immediately
      const freed = await request(app)
        .get("/api/rooms/available")
        .set("Authorization", auth("student1"))
        .query({ date: monday, firstSlot: 2, lastSlot: 2, building: "B", section: 2, floor: 2 });
      assert(freed.body.rooms.some((r) => r.code === "B2.202"));
    });

    await test("Multi-slot approval rolls back completely when middle slot is already closed", async () => {
      const closure = await request(app)
        .post("/api/room-closures")
        .set("Authorization", auth("coordinator"))
        .send({ roomId: String(roomB202._id), date: tuesday, firstSlot: 2, lastSlot: 2, reasonType: "MAINTENANCE", reason: "Projector repair" });
      assert.equal(closure.status, 201);

      // Direct pending request created before closure (simulated via DB) for Slots 1-3
      const preExisting = await RoomReservation.create({
        requester: f.viewers.student1.id,
        room: roomB202._id,
        date: tuesday,
        firstSlot: 1,
        lastSlot: 3,
        attendeeCount: 10,
        purpose: "Three-slot workshop",
        status: "PENDING",
      });

      const approve = await request(app)
        .post(`/api/room-reservations/${preExisting._id}/approve`)
        .set("Authorization", auth("admin"))
        .send({});
      assert.equal(approve.status, 409);
      // Only the closure's Slot 2 occupancy exists; Slots 1 and 3 were NOT leaked
      const occs = await RoomOccupancy.find({ room: roomB202._id, date: tuesday }).lean();
      assert.equal(occs.length, 1);
      assert.equal(occs[0].slotNumber, 2);
      assert.equal(occs[0].sourceType, "CLOSURE");

      // Cancel closure -> room is free again
      const cancelCl = await request(app)
        .post(`/api/room-closures/${closure.body.closure._id}/cancel`)
        .set("Authorization", auth("coordinator"))
        .send({});
      assert.equal(cancelCl.status, 200);
      assert.equal(await RoomOccupancy.countDocuments({ room: roomB202._id, date: tuesday }), 0);

      // Now approving Slots 1-3 succeeds!
      const approveNow = await request(app)
        .post(`/api/room-reservations/${preExisting._id}/approve`)
        .set("Authorization", auth("admin"))
        .send({});
      assert.equal(approveNow.status, 200);
      assert.equal(await RoomOccupancy.countDocuments({ sourceId: preExisting._id }), 3);

      // Adding a closure over an approved reservation is blocked with 409 + conflicts
      const blockedClosure = await request(app)
        .post("/api/room-closures")
        .set("Authorization", auth("admin"))
        .send({ roomId: String(roomB202._id), date: tuesday, firstSlot: 2, lastSlot: 2, reasonType: "EXAM", reason: "Quiz" });
      assert.equal(blockedClosure.status, 409);
      assert(Array.isArray(blockedClosure.body.conflicts) && blockedClosure.body.conflicts.length === 1);

      // Requester cancels their own approved reservation -> releases all 3 slots
      const selfCancel = await request(app)
        .post(`/api/room-reservations/${preExisting._id}/cancel`)
        .set("Authorization", auth("student1"))
        .send({ reason: "No longer needed" });
      assert.equal(selfCancel.status, 200);
      assert.equal(await RoomOccupancy.countDocuments({ sourceId: preExisting._id }), 0);
    });

    await test("Overdue pending requests automatically expire and cannot be approved", async () => {
      const overdue = await RoomReservation.create({
        requester: f.viewers.student1.id,
        room: roomB202._id,
        date: "2020-01-06",
        firstSlot: 1,
        lastSlot: 1,
        attendeeCount: 5,
        purpose: "Old request",
        status: "PENDING",
      });

      const approve = await request(app)
        .post(`/api/room-reservations/${overdue._id}/approve`)
        .set("Authorization", auth("coordinator"))
        .send({});
      assert.equal(approve.status, 409);
      assert.equal((await RoomReservation.findById(overdue._id)).status, "EXPIRED");

      const myList = await request(app)
        .get("/api/room-reservations/my")
        .set("Authorization", auth("student1"))
        .query({ status: "EXPIRED" });
      assert(myList.body.reservations.some((r) => String(r._id) === String(overdue._id)));
    });

    await test("Timetable publish conflict protection blocks CourseOffering and BachelorOffering over approved reservations", async () => {
      // Reserve C7.101 CAD LAB on Wednesday Slot 1 (inside term teaching dates)
      const resReq = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("advisor"))
        .send({ roomId: String(roomLab._id), date: wednesday, firstSlot: 1, lastSlot: 1, attendeeCount: 10, purpose: "Lab demo" });
      assert.equal(resReq.status, 201);
      const approved = await request(app)
        .post(`/api/room-reservations/${resReq.body.reservation._id}/approve`)
        .set("Authorization", auth("admin"))
        .send({});
      assert.equal(approved.status, 200);

      // Bachelor offering targeting C7.101 on Wednesday Slot 1 cannot be published while reservation is active
      const bp = await BachelorProject.create({
        code: "BP-998",
        title: "Reservation conflict project",
        description: "Tests timetable publish conflict against approved room reservations",
        majors: ["CS"],
        supervisor: { fullName: "Dr. Conflict" },
      });
      const bo = await BachelorOffering.create({
        bachelorProject: bp._id,
        academicTerm: f.term._id,
        publicationStatus: "DRAFT",
        meetings: [{ day: "WEDNESDAY", startTime: "08:15", endTime: "09:45", location: "Meeting in c7.101" }],
      });
      const pubBlocked = await request(app)
        .patch(`/api/bachelor-offerings/${bo._id}/publication`)
        .set("Authorization", auth("admin"))
        .send({ publicationStatus: "PUBLISHED" });
      assert.equal(pubBlocked.status, 409);

      // Publishing a valid CourseOffering into a reserved room (B2.202 on Wednesday Slot 3) is blocked with 409
      const resB = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("advisor"))
        .send({ roomId: String(roomB202._id), date: wednesday, firstSlot: 3, lastSlot: 3, attendeeCount: 10, purpose: "Seminar" });
      assert.equal(resB.status, 201);
      assert.equal((await request(app).post(`/api/room-reservations/${resB.body.reservation._id}/approve`).set("Authorization", auth("admin")).send({})).status, 200);

      const course = await Course.create({
        code: "CSEN 799",
        name: "Room Conflict Verification",
        creditHours: 4,
        lectureHours: 2,
        tutorialHours: 2,
        labHours: 0,
        courseType: "CORE",
        faculty: "MET",
        majors: ["CS"],
        offeringSeasons: ["WINTER", "SPRING", "SUMMER"],
        recommendedSemester: 7,
      });
      const offeringPayload = {
        course: String(course._id),
        academicTerm: String(f.term._id),
        publicationStatus: "PUBLISHED",
        instructors: [{ fullName: "Dr. Test", email: "dr.test@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
        groups: [
          { type: "LECTURE", frequency: "WEEKLY", major: "CS", groupNumber: 1, day: "WEDNESDAY", startTime: "10:00", endTime: "11:30", room: "H5", maximumCapacity: 30 },
          { type: "TUTORIAL", frequency: "WEEKLY", major: "CS", groupNumber: 1, lectureGroupNumber: 1, day: "WEDNESDAY", startTime: "11:45", endTime: "13:15", room: "b2.202", maximumCapacity: 30 },
        ],
      };
      const createBlocked = await request(app)
        .post("/api/course-offerings")
        .set("Authorization", auth("admin"))
        .send(offeringPayload);
      assert.equal(createBlocked.status, 409, JSON.stringify(createBlocked.body));

      // Cancel conflicting B2.202 reservation -> publishing course offering now succeeds!
      assert.equal((await request(app).post(`/api/room-reservations/${resB.body.reservation._id}/cancel`).set("Authorization", auth("admin")).send({ reason: "Room needed for class" })).status, 200);
      const createOk = await request(app)
        .post("/api/course-offerings")
        .set("Authorization", auth("admin"))
        .send(offeringPayload);
      assert.equal(createOk.status, 201, JSON.stringify(createOk.body));

      // Cancel conflicting lab reservation -> publishing bachelor offering now succeeds!
      assert.equal((await request(app).post(`/api/room-reservations/${resReq.body.reservation._id}/cancel`).set("Authorization", auth("admin")).send({ reason: "Room needed for bachelor project" })).status, 200);
      const pubOk = await request(app)
        .patch(`/api/bachelor-offerings/${bo._id}/publication`)
        .set("Authorization", auth("admin"))
        .send({ publicationStatus: "PUBLISHED" });
      assert.equal(pubOk.status, 200);

      // Return bachelor offering to draft so we can test concurrent approval vs publish race!
      assert.equal((await request(app).patch(`/api/bachelor-offerings/${bo._id}/publication`).set("Authorization", auth("admin")).send({ publicationStatus: "DRAFT" })).status, 200);

      const raceReq = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("advisor"))
        .send({ roomId: String(roomLab._id), date: wednesday, firstSlot: 1, lastSlot: 1, attendeeCount: 10, purpose: "Concurrent race test" });
      assert.equal(raceReq.status, 201);

      const [approveRace, publishRace] = await Promise.all([
        request(app).post(`/api/room-reservations/${raceReq.body.reservation._id}/approve`).set("Authorization", auth("coordinator")).send({}),
        request(app).patch(`/api/bachelor-offerings/${bo._id}/publication`).set("Authorization", auth("admin")).send({ publicationStatus: "PUBLISHED" }),
      ]);
      const raceStatuses = [approveRace.status, publishRace.status].sort((a, b) => a - b);
      assert.deepEqual(raceStatuses, [200, 409], `Expected [200, 409] for concurrent approve vs publish, got ${JSON.stringify(raceStatuses)}`);
    });

    await test("Notification failure does not roll back an approved reservation", async () => {
      const reqRes = await request(app)
        .post("/api/room-reservations")
        .set("Authorization", auth("student1"))
        .send({ roomId: String(roomH2._id), date: tuesday, firstSlot: 4, lastSlot: 4, attendeeCount: 40, purpose: "Guest talk" });
      assert.equal(reqRes.status, 201);

      const originalCreate = Notification.create;
      Notification.create = async () => { throw new Error("Simulated notification outage"); };
      try {
        const approved = await request(app)
          .post(`/api/room-reservations/${reqRes.body.reservation._id}/approve`)
          .set("Authorization", auth("admin"))
          .send({});
        assert.equal(approved.status, 200);
        assert.equal(approved.body.reservation.status, "APPROVED");
        assert.equal(await RoomOccupancy.countDocuments({ sourceId: reqRes.body.reservation._id }), 1);
      } finally {
        Notification.create = originalCreate;
      }
    });

    await test("Mongoose schema and unique occupancy index enforce invariants directly", async () => {
      await assert.rejects(
        RoomReservation.create({
          requester: f.viewers.student1.id,
          room: roomB202._id,
          date: monday,
          firstSlot: 4,
          lastSlot: 2,
          attendeeCount: 5,
          purpose: "Invalid slot order",
        })
      );
      await RoomOccupancy.create({
        room: roomH2._id,
        roomCode: "H2",
        date: wednesday,
        slotNumber: 5,
        sourceType: "CLOSURE",
        sourceId: f.term._id,
      });
      await assert.rejects(
        RoomOccupancy.create({
          room: roomH2._id,
          roomCode: "H2",
          date: wednesday,
          slotNumber: 5,
          sourceType: "RESERVATION",
          sourceId: f.term._id,
        }),
        (err) => err.code === 11000
      );
    });

    console.log(`${passed} room reservation test groups passed.`);
  } finally {
    await stopDb();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
