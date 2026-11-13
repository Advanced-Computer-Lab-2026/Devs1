const assert = require("node:assert/strict");
const Notification = require("../../src/models/Notification");
const { importCoursesFromCsv } = require("../../src/services/courseImportService");
const { startDb, stopDb, seed, models } = require("./helpers/slotChangeTestDb");

(async () => {
  await startDb();
  try {
    const fixture = await seed();
    const changed = "code,name,creditHours,courseType,lectureHours\nCSEN501,Updated CSEN 501,2,CORE,2";
    const dryRun = await importCoursesFromCsv(changed, { dryRun: true });
    assert.equal(dryRun.imported, false);
    assert.equal(await Notification.countDocuments(), 0);

    const invalid = await importCoursesFromCsv("code,name,creditHours,courseType,lectureHours\nCSEN501,,2,CORE,2");
    assert.equal(invalid.imported, false);
    assert.equal(await Notification.countDocuments(), 0);

    const imported = await importCoursesFromCsv(changed);
    assert.equal(imported.imported, true, JSON.stringify(imported.errors));
    assert.equal((await models.Course.findById(fixture.courses.cA._id)).name, "Updated CSEN 501");
    const notices = await Notification.find({ type: "LINKED_COURSE_UPDATED" }).lean();
    assert.equal(notices.length, 3);
    assert.deepEqual(new Set(notices.map((notice) => String(notice.recipient))), new Set([
      fixture.viewers.student1.id, fixture.viewers.student2.id, fixture.viewers.advisor.id,
    ]));

    const repeated = await importCoursesFromCsv(changed);
    assert.equal(repeated.imported, true);
    assert.equal(await Notification.countDocuments({ type: "LINKED_COURSE_UPDATED" }), 3);
    console.log("PASS course import linked recipients, dry run, invalid input, and unchanged repeat");
  } finally {
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
