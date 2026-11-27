const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const User = require("../../src/models/User");
const Advisor = require("../../src/models/Advisor");
const Notification = require("../../src/models/Notification");

// All writes use the disposable local MongoDB; no external email is sent.
process.env.EMAIL_MODE = "console";

(async () => {
  await startDb();
  try {
    const actors = {};
    for (const role of ["COORDINATOR", "ADMINISTRATOR", "ADVISOR", "STUDENT"]) {
      const user = await User.create({ username: `membership-${role}`, fullName: role,
        email: `membership-${role}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "test-only", role });
      actors[role] = { id: String(user._id), role };
    }
    const target = await User.findById(actors.ADVISOR.id);
    const app = buildApp();
    const endpoint = "/api/coordinator/advisors";
    const call = (method, body = { email: target.email }, actor = actors.COORDINATOR) => {
      const pending = request(app)[method](endpoint);
      if (actor) pending.set("Authorization", bearer(actor));
      return pending.send(body);
    };

    assert.equal((await call("post", undefined, null)).status, 401);
    for (const role of ["ADMINISTRATOR", "ADVISOR", "STUDENT"]) {
      assert.equal((await call("post", undefined, actors[role])).status, 403);
    }
    for (const body of [{}, { email: "" }, { email: null }, { email: 42 },
      { email: { $ne: "" } }, { email: "bad" }, { email: "advisor@gmail.com" },
      { email: target.email, role: "COORDINATOR" }]) {
      assert.equal((await call("post", body)).status, 400);
    }
    assert.equal((await call("post", { email: "missing@guc.edu.eg" })).status, 404);
    assert.equal((await call("post", { email: "membership-coordinator@guc.edu.eg" })).status, 404);
    assert.equal(await Advisor.countDocuments(), 0);
    console.log("PASS: Authentication, coordinator authorization, Joi validation and advisor role checks.");

    const added = await call("post");
    assert.equal(added.status, 200);
    assert.equal(added.body.advisor.advisingSystemStatus, "ACTIVE");
    const original = await Advisor.findOne({ user: target._id }).lean();
    assert.equal(String(original.addedBy), actors.COORDINATOR.id);
    const notificationCount = await Notification.countDocuments();
    assert(notificationCount > 0);
    console.log("PASS: New advisor membership persists with a valid user reference and notifications.");

    for (const email of [target.email, ` ${target.email.toUpperCase()} `]) {
      const duplicate = await call("post", { email });
      assert.equal(duplicate.status, 409);
      assert.deepEqual(duplicate.body, { message: "The advisor is already in the advising system." });
      assert.deepEqual(await Advisor.findOne({ user: target._id }).lean(), original);
      assert.equal(await Advisor.countDocuments({ user: target._id }), 1);
      assert.equal(await Notification.countDocuments(), notificationCount);
    }
    console.log("PASS: Repeated/normalized duplicate additions return the correct message without changing audit data or notifications.");

    const removed = await call("delete");
    assert.equal(removed.status, 200);
    assert.equal(removed.body.advisor.advisingSystemStatus, "REMOVED");
    const removedRecord = await Advisor.findById(original._id).lean();
    assert(removedRecord.removedAt);
    assert.equal(String(removedRecord.removedBy), actors.COORDINATOR.id);
    assert.equal((await call("delete")).status, 404);
    const restored = await call("post");
    assert.equal(restored.status, 200);
    assert.equal(restored.body.advisor.advisingSystemStatus, "ACTIVE");
    const restoredRecord = await Advisor.findOne({ user: target._id }).lean();
    assert.equal(String(restoredRecord._id), String(original._id));
    assert.equal(restoredRecord.removedAt, undefined);
    assert.equal(restoredRecord.removedBy, undefined);
    assert.equal(await Advisor.countDocuments({ user: target._id }), 1);
    assert.equal((await call("post")).status, 409);
    console.log("PASS: Removal and restoration retain the advisor record; adding the restored member is rejected.");
  } finally {
    await stopDb();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
