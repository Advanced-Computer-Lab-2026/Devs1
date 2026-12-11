const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const CvDraft = require("../../src/models/CvDraft");
const { validateCvDraftBody } = require("../../src/validators/cvDraftValidator");
const { renderCvDraftDocument } = require("../../src/services/cvDraftDocumentService");

const validateBody = (body) => new Promise((resolve) => {
  const req = { body };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(payload) { resolve({ status: this.statusCode, payload }); },
  };
  validateCvDraftBody(req, res, () => resolve({ status: 200, body: req.validated.body }));
});

const assertModelRejects = async (draft, path) => {
  const document = new CvDraft({ student: new mongoose.Types.ObjectId(), ...draft });
  await assert.rejects(document.validate(), (error) => {
    assert.ok(error.errors[path], "Expected Mongoose validation to reject " + path + ".");
    return true;
  });
};

(async () => {
  const valid = {
    title: "Career CV",
    contact: { email: "person@example.com", website: "https://example.com", linkedIn: "https://linkedin.com/in/person", github: "https://github.com/person" },
    education: [{ title: "BSc", startDate: "2022-09-01", endDate: "2026-06-01" }],
    projects: [{ title: "Portfolio", toolsUsed: "React", skills: "Accessibility", description: "A project." }],
    skills: ["JavaScript"],
    languages: ["English"],
  };
  const accepted = await validateBody(valid);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.education[0].location, "");
  const sparse = await validateBody({ title: "A draft", contact: {} });
  assert.equal(sparse.status, 200, "CV sections and contact details should remain optional.");
  assert.deepEqual(sparse.body.contact, { fullName: "", email: "", phone: "", location: "", website: "", linkedIn: "", github: "" });
  for (const section of ["activities", "experience", "projects", "certifications"]) {
    assert.deepEqual(sparse.body[section], [], section + " should be optional and default to an empty list.");
  }
  for (const title of [undefined, "", "   "]) {
    const untitled = await validateBody({ ...(title === undefined ? {} : { title }), contact: {} });
    assert.equal(untitled.status, 200, "CV version name should be optional.");
    assert.equal(untitled.body.title, "Untitled CV", "Missing or blank names should use the default title.");
  }

  const invalidCases = [
    [{ ...valid, contact: { ...valid.contact, email: "not-an-email" } }, "contact.email"],
    [{ ...valid, contact: { ...valid.contact, website: "example.com" } }, "contact.website"],
    [{ ...valid, contact: { ...valid.contact, github: "github.com/person" } }, "contact.github"],
    [{ ...valid, education: [{ startDate: "2026-09-01", endDate: "2026-06-01" }] }, "education.0"],
    [{ ...valid, projects: [{ title: "X".repeat(161) }] }, "projects.0.title"],
    [{ ...valid, skills: Array.from({ length: 101 }, () => "Skill") }, "skills"],
    [{ ...valid, languages: ["L".repeat(101)] }, "languages.0"],
  ];
  for (const [body, field] of invalidCases) {
    const result = await validateBody(body);
    assert.equal(result.status, 400, "Expected " + field + " to be rejected.");
    assert.ok(result.payload.errors.some((error) => error.field === field || field.endsWith(".0") && error.field === field.slice(0, -2)), "Expected a validation error for " + field + ".");
  }

  await assertModelRejects({ title: "A", contact: { email: "bad" } }, "contact.email");
  await assertModelRejects({ title: "A", contact: { website: "example.com" } }, "contact.website");
  await assertModelRejects({ title: "A", contact: { github: "github.com/person" } }, "contact.github");
  await assertModelRejects({ title: "A", education: [{ startDate: "2026-09-01", endDate: "2026-06-01" }] }, "education.0.endDate");
  await assertModelRejects({ title: "A", languages: Array.from({ length: 51 }, () => "English") }, "languages");
  for (const title of [undefined, ""]) {
    const document = new CvDraft({ student: new mongoose.Types.ObjectId(), ...(title === undefined ? {} : { title }), contact: {} });
    await document.validate();
    assert.equal(document.title, "Untitled CV", "Mongoose should default missing or blank CV names.");
    assert.equal(document.contact.github, "", "GitHub profile should be optional and default to empty.");
  }
  const exportedDocument = renderCvDraftDocument({ title: "A", contact: { github: "https://github.com/person" } });
  assert.ok(exportedDocument.toString("ascii").includes("https://github.com/person"), "GitHub profile should appear in document exports.");

  console.log("CV draft validation passed: optional sparse drafts, email and URL formats, date order, field and list limits, and Mongoose constraints.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
