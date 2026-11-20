// Requirements 41/42: real authentication, routes, validation and MongoDB.
const assert = require("node:assert/strict");
const request = require("supertest");
const { startDb, stopDb, reconnectDb, buildApp, bearer, seed, counts, createRunner,
  lectureRequestBody, models } = require("./helpers/slotChangeTestDb");

const BASE = "/api/slot-change-requests";
(async () => {
  const { test, finish } = createRunner("Slot-change history and withdrawal integration");
  await startDb();
  const app = buildApp();
  const call = (method, path, viewer, body) => {
    const req = request(app)[method](BASE + path);
    if (viewer) req.set("Authorization", bearer(viewer));
    return body ? req.send(body) : req;
  };
  try {
    const f = await seed();
    const owner = f.viewers.student1;
    const ids = {};
    await test("empty history and authentication/role restrictions", async () => {
      const empty = await call("get", "/me", owner);
      assert.equal(empty.status, 200);
      assert.deepEqual(empty.body, { count: 0, requests: [] });
      assert.equal((await call("get", "/me")).status, 401);
      for (const viewer of [f.viewers.normal, f.viewers.advisor, f.viewers.coordinator, f.viewers.admin]) {
        assert.equal((await call("get", "/me", viewer)).status, 403);
      }
    });
    for (const status of ["WITHDRAWN", "REJECTED", "APPROVED", "PENDING"]) {
      await test(`create history through real ${status} transition`, async () => {
        const body = lectureRequestBody(f);
        if (status === "PENDING") {
          Object.assign(body.currentSlot, { groupNumber: 2, day: "TUESDAY" });
        }
        const created = await call("post", "", owner, body);
        assert.equal(created.status, 201, JSON.stringify(created.body));
        ids[status] = created.body.request.id;
        if (status === "WITHDRAWN") {
          assert.equal((await call("post", `/${ids[status]}/withdraw`, owner)).status, 200);
        } else if (status !== "PENDING") {
          const staff = status === "REJECTED" ? f.viewers.advisor : f.viewers.coordinator;
          const decision = { decision: status, responseNote: `${status} by ${staff.role}` };
          if (status === "APPROVED") decision.replacementSlot = {
            courseOffering: String(f.offerings.offA._id), groupNumber: 2,
          };
          assert.equal((await call("patch", `/${ids[status]}/decide`, staff, decision)).status, 200);
        }
      });
    }
    await test("all four statuses, response notes and exact replacement survive reconnection", async () => {
      await reconnectDb();
      const res = await call("get", "/me", owner);
      assert.equal(res.status, 200);
      assert.equal(res.body.count, 4);
      assert.deepEqual(new Set(res.body.requests.map((row) => row.status)), new Set(Object.keys(ids)));
      const approved = res.body.requests.find((row) => row.status === "APPROVED");
      assert.equal(approved.responseNote, "APPROVED by COORDINATOR");
      assert.deepEqual(approved.decidedBy, { fullName: "Main Coordinator", role: "COORDINATOR" });
      const rejected = res.body.requests.find((row) => row.status === "REJECTED");
      assert.deepEqual(rejected.decidedBy, { fullName: "Assigned Advisor", role: "ADVISOR" });
      assert.equal(rejected.responseNote, "REJECTED by ADVISOR");
      assert.equal(approved.approvedReplacementSlot.groupNumber, 2);
      assert.equal(approved.approvedReplacementSlot.day, "TUESDAY");
      assert.ok(approved.decidedAt);
      for (const row of res.body.requests.filter((row) => row.status !== "APPROVED")) {
        assert.equal(row.approvedReplacementSlot, null);
      }
      assert.equal((await call("get", "/me", f.viewers.student2)).body.count, 0);
    });
    await test("withdraw rejects terminal requests, foreign owners, bad IDs and staff", async () => {
      for (const status of ["APPROVED", "REJECTED", "WITHDRAWN"]) {
        assert.equal((await call("post", `/${ids[status]}/withdraw`, owner)).status, 400);
        assert.equal((await models.SlotChangeRequest.findById(ids[status])).status, status);
      }
      assert.equal((await call("post", `/${ids.PENDING}/withdraw`, f.viewers.student2)).status, 403);
      for (const viewer of [f.viewers.advisor, f.viewers.coordinator, f.viewers.normal]) {
        assert.equal((await call("post", `/${ids.PENDING}/withdraw`, viewer)).status, 403);
      }
      assert.equal((await call("post", `/${ids.PENDING}/withdraw`)).status, 401);
      assert.equal((await call("post", "/bad/withdraw", owner)).status, 400);
      assert.equal((await call("post", `/${"0".repeat(24)}/withdraw`, owner)).status, 404);
    });
    await test("concurrent withdrawals commit once without altering schedule or seat counts", async () => {
      const before = await models.Schedule.findById(f.schedules.sch1._id).lean();
      const seats = await counts(f.offerings.offA._id, "LECTURE", 2);
      const results = await Promise.all([1, 2].map(() => call("post", `/${ids.PENDING}/withdraw`, owner)));
      assert.equal(results.filter((res) => res.status === 200).length, 1);
      assert.ok(results.every((res) => [200, 400, 409].includes(res.status)));
      assert.deepEqual(await models.Schedule.findById(before._id).lean(), before);
      assert.deepEqual(await counts(f.offerings.offA._id, "LECTURE", 2), seats);
      const saved = await models.SlotChangeRequest.findById(ids.PENDING).lean();
      assert.equal(saved.status, "WITHDRAWN");
      assert.ok(saved.withdrawnAt);
    });
    await test("legacy decisions without a responder retain history and return null identity", async () => {
      await models.SlotChangeRequest.updateOne({ _id: ids.APPROVED }, { $unset: { decidedBy: "" } }, { runValidators: true });
      const history = await call("get", "/me", owner);
      assert.equal(history.status, 200);
      const approved = history.body.requests.find((row) => row.id === ids.APPROVED);
      assert.equal(approved.decidedBy, null);
      assert.equal(approved.approvedReplacementSlot.groupNumber, 2);
    });
  } finally {
    await stopDb();
    finish();
  }
})();
