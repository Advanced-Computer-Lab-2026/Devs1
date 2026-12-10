const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const mongoose = require("mongoose");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const CvDraft = require("../../src/models/CvDraft");

const path = "/api/cv-drafts/me";
const input = {
  title: "Internship CV",
  contact: { fullName: "Fixture Student", email: "student@example.com" },
  projects: [{ title: "Scheduler", toolsUsed: "React", skills: "Testing", description: "Built a calendar." }],
};
let app;
let fixture;

before(async () => {
  await startDb();
  fixture = await seed();
  app = buildApp();
});

after(stopDb);

function send(viewer, method, url, body) {
  let req = request(app)[method](url);
  if (viewer) req = req.set("Authorization", bearer(viewer));
  return body === undefined ? req : req.send(body);
}

function getRtf(viewer, url) {
  return send(viewer, "get", url)
    .buffer(true)
    .parse((res, done) => {
      res.setEncoding("ascii");
      let body = "";
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => done(null, body));
    })
    .expect(200).expect("Content-Type", /application\/rtf/);
}

test("students can create, list, edit, export, and delete a persisted CV", async () => {
  const owner = fixture.viewers.student1;
  const created = await send(owner, "post", path, input).expect(201);
  const id = created.body.draft._id;
  const url = `${path}/${id}`;
  const stored = await CvDraft.findById(id).lean();
  assert.equal(String(stored.student), String(fixture.students.s1._id));
  assert.equal(stored.projects[0].toolsUsed, "React");

  const list = await send(owner, "get", path).expect(200);
  assert.deepEqual(list.body.drafts.map(draft => draft._id), [id]);
  const edit = { ...input, title: "Updated CV", summary: "Built {tools} with care." };
  await send(owner, "put", url, edit).expect(200);
  const reloaded = await send(owner, "get", url).expect(200);
  assert.equal(reloaded.body.draft.summary, edit.summary);
  assert.equal((await CvDraft.findById(id).lean()).title, edit.title);

  const pdf = await send(owner, "get", `${url}/pdf`).expect(200).expect("Content-Type", /application\/pdf/);
  assert.equal(pdf.headers["content-disposition"], 'attachment; filename="Updated-CV.pdf"');
  assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
  const rtf = await getRtf(owner, `${url}/document`);
  assert.equal(rtf.headers["content-disposition"], 'attachment; filename="Updated-CV.rtf"');
  assert.ok(rtf.body.startsWith("{\\rtf1"));
  assert.ok(rtf.body.includes("Built \\{tools\\} with care."));

  await send(owner, "delete", url, {}).expect(200);
  await send(owner, "get", url).expect(404);
  assert.equal(await CvDraft.exists({ _id: id }), null);
});

test("authentication, role, and ownership apply to CV reads, exports, and mutations", async () => {
  const owner = fixture.viewers.student1;
  const other = fixture.viewers.student2;
  const created = await send(owner, "post", path, input).expect(201);
  const url = `${path}/${created.body.draft._id}`;
  await send(null, "get", path).expect(401);
  await send(fixture.viewers.advisor, "get", path).expect(403);
  const list = await send(other, "get", path).expect(200);
  assert.deepEqual(list.body.drafts, []);
  for (const suffix of ["", "/pdf", "/document"]) await send(other, "get", url + suffix).expect(404);
  await send(other, "put", url, { ...input, title: "Foreign edit" }).expect(404);
  await send(other, "delete", url, {}).expect(404);
  const result = await send(owner, "get", url).expect(200);
  assert.equal(result.body.draft.title, input.title);
});

test("Joi rejects invalid payloads and Mongoose rejects invalid draft fields", async () => {
  const owner = fixture.viewers.student1;
  const count = await CvDraft.countDocuments();
  for (const invalid of [
    {},
    { ...input, title: " " },
    { ...input, title: "x".repeat(101) },
    { ...input, contact: { email: "invalid" } },
    { ...input, projects: [{ toolsUsed: "x".repeat(501) }] },
    { ...input, student: String(fixture.students.s2._id) },
  ]) await send(owner, "post", path, invalid).expect(400);
  await send(owner, "get", `${path}/invalid-id`).expect(400);
  await send(owner, "get", `${path}/${new mongoose.Types.ObjectId()}`).expect(404);
  assert.equal(await CvDraft.countDocuments(), count);

  const boundary = await send(owner, "post", path, { ...input, title: "x".repeat(100) }).expect(201);
  const url = `${path}/${boundary.body.draft._id}`;
  await send(owner, "put", url, { ...input, projects: null }).expect(400);
  await send(owner, "delete", url, { unexpected: true }).expect(400);
  assert.equal((await send(owner, "get", url).expect(200)).body.draft.title.length, 100);
  await assert.rejects(CvDraft.create({ ...input, title: "x".repeat(101), student: fixture.students.s1._id }), {
    name: "ValidationError",
  });
});

test("RTF export preserves Unicode, line breaks, and literal formatting characters", async () => {
  const owner = fixture.viewers.student2;
  const created = await send(owner, "post", path, {
    title: "السيرة الذاتية",
    contact: { fullName: "أحمد" },
    summary: "Café {notes}\\draft\nSecond\tline 😀",
    projects: [{ title: "Scheduling", toolsUsed: "React", skills: "Testing" }],
  }).expect(201);
  const rtf = await getRtf(owner, `${path}/${created.body.draft._id}/document`);
  assert.equal(rtf.headers["content-disposition"], 'attachment; filename="student-cv.rtf"');
  assert.ok(rtf.body.includes("\\u1571?\\u1581?\\u1605?\\u1583?"), "Arabic name uses RTF Unicode escapes");
  assert.ok(rtf.body.includes("Caf\\u233? \\{notes\\}\\\\draft\\line Second\\tab line \\u-10179?\\u-8704?"));
  assert.ok(rtf.body.includes("Tools used: React"));
  assert.ok(rtf.body.includes("Skills: Testing"));
});
