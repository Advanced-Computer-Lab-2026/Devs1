require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const mongoose = require("mongoose");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");

const reconcileCurriculumDatabase = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  // These legacy records used the same logical codes without the workbook's
  // separator. Move their references to the canonical workbook-backed rows.
  for (const legacyCode of ["CSEN701", "CSEN702"]) {
    const legacy = await Course.findOne({ code: legacyCode }).lean();
    const canonicalCode = legacyCode.replace(/([A-Z]+)(\d+)/, "$1 $2");
    const canonical = await Course.findOne({ code: canonicalCode }).lean();
    if (!legacy || !canonical) continue;

    await CourseOffering.updateMany(
      { course: legacy._id },
      { $set: { course: canonical._id } }
    );
    await Schedule.updateMany(
      { "entries.course": legacy._id },
      { $set: { "entries.$[entry].course": canonical._id } },
      { arrayFilters: [{ "entry.course": legacy._id }] }
    );
    await StandardScheduleTemplate.updateMany(
      { "courses.course": legacy._id },
      { $set: { "courses.$[entry].course": canonical._id } },
      { arrayFilters: [{ "entry.course": legacy._id }] }
    );
    await Course.deleteOne({ _id: legacy._id });
  }

  // These are known test-only rows and are not present in Book1.xlsx. Remove
  // them only when no remaining record references them.
  for (const code of ["CSEN799", "HUMA 201", "KAREEM", "MATH 204"]) {
    const course = await Course.findOne({ code }).lean();
    if (!course) continue;

    const orphanOfferings = await CourseOffering.find({ course: course._id }).lean();
    const canRemoveOfferings = orphanOfferings.every(
      (offering) =>
        (offering.groups || []).every((group) => (group.assignedStudentCount || 0) === 0)
    );
    if (canRemoveOfferings && orphanOfferings.length > 0) {
      await CourseOffering.deleteMany({ course: course._id });
    }

    const references = await Promise.all([
      CourseOffering.countDocuments({ course: course._id }),
      Schedule.countDocuments({ "entries.course": course._id }),
      StandardScheduleTemplate.countDocuments({ "courses.course": course._id }),
    ]);
    if (references.every((count) => count === 0)) {
      await Course.deleteOne({ _id: course._id });
    } else {
      console.warn(`Keeping ${code}; it still has references: ${references.join(", ")}.`);
    }
  }

  const remaining = await Course.find({}).select("code").lean();
  console.log(`Curriculum reconciliation complete. Course records: ${remaining.length}.`);
  console.log(`Codes with spaces: ${remaining.filter((course) => /[A-Z]+ \d+/.test(course.code)).length}.`);
};

reconcileCurriculumDatabase()
  .catch((error) => {
    console.error("Curriculum reconciliation failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
