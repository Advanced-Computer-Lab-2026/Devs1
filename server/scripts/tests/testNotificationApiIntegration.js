const assert = require("node:assert/strict");
const request = require("supertest");
const Notification = require("../../src/models/Notification");
const { notifyAffectedUsers } = require("../../src/services/notificationService");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/slotChangeTestDb");

(async () => {
  await startDb();
  try {
    const fixture = await seed();
    const app = buildApp();
    const created = await notifyAffectedUsers({ actorUserId: fixture.viewers.coordinator.id,
      recipientUserIds: [fixture.viewers.student1.id, fixture.viewers.advisor.id, fixture.viewers.student1.id],
      type: "TEST_LINKED_CHANGE", title: "Schedule changed", message: "An assigned schedule changed." });
    assert.equal(created.length, 2);
    assert.equal(await Notification.countDocuments({ type: "TEST_LINKED_CHANGE" }), 2);

    const studentList = await request(app).get("/api/notifications").set("Authorization", bearer(fixture.viewers.student1));
    assert.equal(studentList.status, 200);
    assert.equal(studentList.body.notifications.length, 1);
    assert.equal(studentList.body.notifications[0].isRead, false);
    const noticeId = studentList.body.notifications[0]._id;

    const advisorList = await request(app).get("/api/notifications").set("Authorization", bearer(fixture.viewers.advisor));
    assert.equal(advisorList.status, 200);
    assert.equal(advisorList.body.notifications.length, 1);
    assert.notEqual(advisorList.body.notifications[0]._id, noticeId);
    assert.equal((await request(app).get("/api/notifications").set("Authorization", bearer(fixture.viewers.student2))).body.notifications.length, 0);
    assert.equal((await request(app).get("/api/notifications")).status, 401);

    const readPath = `/api/notifications/${noticeId}/read`;
    assert.equal((await request(app).patch(readPath).set("Authorization", bearer(fixture.viewers.student2))).status, 404);
    assert.equal((await request(app).patch("/api/notifications/invalid/read").set("Authorization", bearer(fixture.viewers.student1))).status, 400);
    const read = await request(app).patch(readPath).set("Authorization", bearer(fixture.viewers.student1));
    assert.equal(read.status, 200);
    assert.equal(read.body.notification.isRead, true);
    assert.equal((await Notification.findById(noticeId)).isRead, true);
    console.log("PASS notification API authentication, recipient isolation, Joi ID validation, and persisted read state");
  } finally {
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
