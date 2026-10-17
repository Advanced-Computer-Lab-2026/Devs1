require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const BachelorProject = require("../../src/models/BachelorProject");
const projects = require("../../data/bachelorProjects");

// Loads server/data/bachelorProjects.js into the database (requirement 60).
// Every listed project is created or updated by its code; projects not in the
// file are left alone. Add --check to validate the file without writing.

const checkOnly = process.argv.includes("--check");

const validateProjects = async (entries) => {
  const errors = [];
  if (!Array.isArray(entries)) return ["The file must export an array of projects."];
  const seen = new Set();
  for (const [index, entry] of entries.entries()) {
    const label = `project ${index + 1}${entry?.code ? ` (${entry.code})` : ""}`;
    const unknown = Object.keys(entry || {}).filter((key) => !["code", "title", "description", "supervisor", "majors"].includes(key));
    if (unknown.length) errors.push(`${label}: unknown field(s) ${unknown.join(", ")}.`);
    const code = String(entry?.code || "").trim().toUpperCase();
    if (seen.has(code)) errors.push(`${label}: duplicate code.`);
    seen.add(code);
    try {
      await new BachelorProject(entry).validate();
    } catch (error) {
      errors.push(`${label}: ${Object.values(error.errors || {}).map((item) => item.message).join(" ") || error.message}`);
    }
  }
  return errors;
};

const seedBachelorProjects = async () => {
  const errors = await validateProjects(projects);
  if (errors.length) {
    console.error(`\nThe bachelor projects file has ${errors.length} problem(s); nothing was written:\n`);
    errors.forEach((error) => console.error(`  - ${error}`));
    process.exitCode = 1;
    return;
  }
  if (checkOnly) {
    console.log(`Bachelor projects file is valid (${projects.length} projects). Nothing was written.`);
    return;
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    for (const project of projects) {
      const code = project.code.trim().toUpperCase();
      await BachelorProject.findOneAndUpdate(
        { code },
        { $set: { ...project, code } },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
      console.log(`${code}  ${project.title}`);
    }
    console.log(`\nBachelor projects seeded: ${projects.length}.`);
  } finally {
    await mongoose.connection.close();
  }
};

seedBachelorProjects().catch((error) => {
  console.error("Bachelor project seeding failed:", error.message);
  process.exitCode = 1;
});
