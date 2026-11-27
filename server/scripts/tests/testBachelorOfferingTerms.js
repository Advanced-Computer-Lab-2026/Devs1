// Real API and browser tests against disposable local MongoDB; never uses Atlas.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const request = require("supertest");
const mongoose = require("mongoose");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const AcademicTerm = require("../../src/models/AcademicTerm");
const BachelorProject = require("../../src/models/BachelorProject");
const BachelorOffering = require("../../src/models/BachelorOffering");

let passed = 0;
const check = async (label, run) => { await run(); console.log(`PASS ${label}`); passed += 1; };

(async () => {
  await startDb();
  let httpServer;
  try {
    const fixture = await seed();
    await Promise.all([BachelorProject.syncIndexes(), BachelorOffering.syncIndexes()]);
    const app = buildApp();
    const { admin, coordinator, student1 } = fixture.viewers;
    const api = (method, url, body, actor = admin) => {
      const call = request(app)[method](url);
      if (actor) call.set("Authorization", bearer(actor));
      return body === undefined ? call : call.send(body);
    };
    const cloneTerm = async (academicYear, season) => {
      const { _id, __v, createdAt, updatedAt, ...data } = fixture.term.toObject();
      return AcademicTerm.create({ ...data, academicYear, season });
    };
    const winter = fixture.term;
    const spring = await cloneTerm("2026/2027", "SPRING");
    const nextWinter = await cloneTerm("2027/2028", "WINTER");
    const summer = await cloneTerm("2026/2027", "SUMMER");
    const projects = [];
    for (const code of ["BP-001", "BP-002"]) {
      const response = await api("post", "/api/bachelor-projects", { code, title: `Project ${code}`,
        description: "A valid project for testing academic term selection.",
        supervisor: { fullName: "Dr Term Supervisor", email: "supervisor@guc.edu.eg" }, majors: ["CS"] });
      assert.equal(response.status, 201, JSON.stringify(response.body));
      projects.push(response.body.project);
    }
    const meetings = [{ day: "SUNDAY", startTime: "08:15", endTime: "09:45", location: "C2.101" }];
    const body = (project, term) => ({ bachelorProject: project.id, academicTerm: String(term._id), meetings });
    const create = (project, term) => api("post", "/api/bachelor-offerings", body(project, term));
    let winterOffering;
    await check("Offerings persist against the selected Winter and Spring terms", async () => {
      for (const [project, term] of [[projects[0], winter], [projects[1], spring]]) {
        const response = await create(project, term);
        assert.equal(response.status, 201, JSON.stringify(response.body));
        const saved = await BachelorOffering.findById(response.body.offering.id);
        assert.equal(String(saved.academicTerm), String(term._id));
        assert.equal(String(saved.bachelorProject), project.id);
        assert.equal(response.body.offering.academicTerm.id, String(term._id));
        if (term === winter) winterOffering = response.body.offering;
      }
    });
    await check("API rejects duplicate term/project pairs and invalid or missing term references", async () => {
      assert.equal((await create(projects[0], winter)).status, 409);
      assert.equal((await create(projects[0], summer)).status, 409);
      assert.equal((await create(projects[0], { _id: new mongoose.Types.ObjectId() })).status, 404);
      for (const academicTerm of [undefined, null, "invalid"]) {
        assert.equal((await api("post", "/api/bachelor-offerings", { ...body(projects[0], spring), academicTerm })).status, 400);
      }
      assert.equal(await BachelorOffering.countDocuments(), 2);
    });
    await check("Authentication, admin-only creation and immutable existing offering terms remain enforced", async () => {
      assert.equal((await api("post", "/api/bachelor-offerings", body(projects[0], spring), null)).status, 401);
      for (const actor of [coordinator, student1]) {
        assert.equal((await api("post", "/api/bachelor-offerings", body(projects[0], spring), actor)).status, 403);
      }
      assert.equal((await api("put", `/api/bachelor-offerings/${winterOffering.id}`,
        { meetings, academicTerm: String(spring._id) })).status, 400);
      const result = await api("get", `/api/bachelor-offerings?academicTerm=${winter._id}`);
      assert.deepEqual(result.body.offerings.map((offering) => offering.id), [winterOffering.id]);
    });
    if (process.argv.includes("--ui")) {
      httpServer = await new Promise((resolve) => {
        const server = app.listen(0, "127.0.0.1", () => resolve(server));
      });
      const { runBachelorOfferingTermsUi } = await import(pathToFileURL(path.resolve(__dirname,
        "../../../client/testSuiteBachelorOfferingTerms.mjs")).href);
      await runBachelorOfferingTermsUi({ baseUrl: `http://127.0.0.1:${httpServer.address().port}`,
        fixture, terms: { winter, spring, nextWinter, summer }, projects, bearer, check });
      await check("Browser-created offerings retain their selected term and project after reload", async () => {
        for (const term of [spring, nextWinter]) {
          const saved = await BachelorOffering.findOne({ bachelorProject: projects[0].id, academicTerm: term._id });
          assert.ok(saved);
          assert.equal(saved.meetings[0].location, "Chosen session room");
        }
      });
    }
    console.log(`Bachelor offering terms: ${passed} checks passed.`);
  } finally {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
