const assert = require("node:assert/strict");
const BachelorProject = require("../../src/models/BachelorProject");
const BachelorOffering = require("../../src/models/BachelorOffering");
const Notification = require("../../src/models/Notification");
const { updateProject, updateOffering } = require("../../src/services/bachelorCatalogueService");
const { startDb, stopDb, seed } = require("./helpers/slotChangeTestDb");

(async () => {
  await startDb();
  try {
    const fixture = await seed();
    const details = { code: "BP-901", title: "Schedule Research", description: "Research university schedule planning.",
      supervisor: { fullName: "Dr Schedule", email: "schedule@guc.edu.eg" }, majors: ["CS"] };
    const project = await BachelorProject.create(details);
    const meeting = { day: "MONDAY", startTime: "08:15", endTime: "09:45", location: "C2.101" };
    const offering = await BachelorOffering.create({ bachelorProject: project._id, academicTerm: fixture.term._id,
      meetings: [meeting], publicationStatus: "PUBLISHED", assignedStudent: fixture.students.s1._id });

    await updateProject(project._id, { ...details, title: "Schedule Planning Research" });
    let notices = await Notification.find({ type: "ASSIGNED_BACHELOR_UPDATED" }).lean();
    assert.equal(notices.length, 2);
    assert.deepEqual(new Set(notices.map((item) => String(item.recipient))),
      new Set([fixture.viewers.student1.id, fixture.viewers.advisor.id]));

    await updateProject(project._id, { ...details, title: "Schedule Planning Research" });
    assert.equal(await Notification.countDocuments({ type: "ASSIGNED_BACHELOR_UPDATED" }), 2);

    await updateOffering(offering._id, { meetings: [{ ...meeting, location: "C2.102" }] });
    notices = await Notification.find({ type: "ASSIGNED_BACHELOR_UPDATED" }).lean();
    assert.equal(notices.length, 4);
    await updateOffering(offering._id, { meetings: [{ ...meeting, location: "C2.102" }] });
    assert.equal(await Notification.countDocuments({ type: "ASSIGNED_BACHELOR_UPDATED" }), 4);
    console.log("PASS assigned bachelor project and meeting notices, linked recipients, and unchanged repeats");
  } finally {
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
