const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Notification = require("../../src/models/Notification");
const { updateCourse } = require("../../src/services/courseService");
const { updateAcademicTerm } = require("../../src/services/academicTermService");
const { updateCourseOffering, upsertCourseOfferingGroup, deleteCourseOfferingGroup } = require("../../src/services/courseOfferingService");
const { startDb, stopDb, seed, models } = require("./helpers/slotChangeTestDb");

(async () => {
  await startDb();
  try {
    const fixture = await seed();
    const expected = new Set([fixture.viewers.student1.id, fixture.viewers.student2.id, fixture.viewers.advisor.id]);
    await updateCourse(fixture.courses.cA._id, { name: "Updated CSEN 501" });
    let notices = await Notification.find({ type: "LINKED_COURSE_UPDATED" }).lean();
    assert.equal(notices.length, 3);
    assert.deepEqual(new Set(notices.map((notice) => String(notice.recipient))), expected);
    await updateCourse(fixture.courses.cA._id, { name: "Updated CSEN 501" });
    assert.equal(await Notification.countDocuments({ type: "LINKED_COURSE_UPDATED" }), 3);

    const teachingEndDate = new Date(fixture.term.teachingEndDate.getTime() + 86400000);
    await updateAcademicTerm(fixture.term._id, { teachingEndDate });
    notices = await Notification.find({ type: "LINKED_ACADEMIC_TERM_UPDATED" }).lean();
    assert.equal(notices.length, 3);
    assert.deepEqual(new Set(notices.map((notice) => String(notice.recipient))), expected);
    await updateAcademicTerm(fixture.term._id, { teachingEndDate });
    assert.equal(await Notification.countDocuments({ type: "LINKED_ACADEMIC_TERM_UPDATED" }), 3);

    await models.CourseOffering.updateOne({ _id: fixture.offerings.offA._id }, { $set: {
      instructors: [{ fullName: "Dr Test", email: "test@guc.edu.eg", role: "DOCTOR" }],
      eligibleGroups: [1, 2, 3, 4].map((number) => ({ major: "CS", semester: 5, studyGroup: String(number) })),
    } }, { runValidators: true });
    const groups = fixture.offerings.offA.groups.map((group) => group.toObject());
    groups[0].room = "H7";
    await updateCourseOffering(fixture.offerings.offA._id, { groups });
    notices = await Notification.find({ type: "ASSIGNED_COURSE_OFFERING_UPDATED" }).lean();
    assert.equal(notices.length, 3);
    assert.deepEqual(new Set(notices.map((notice) => String(notice.recipient))), expected);
    await updateCourseOffering(fixture.offerings.offA._id, { groups });
    assert.equal(await Notification.countDocuments({ type: "ASSIGNED_COURSE_OFFERING_UPDATED" }), 3);

    const slot = { ...groups[0], room: "H8" };
    await upsertCourseOfferingGroup(fixture.offerings.offA._id, slot);
    assert.equal(await Notification.countDocuments({ type: "ASSIGNED_COURSE_OFFERING_UPDATED" }), 6);
    await upsertCourseOfferingGroup(fixture.offerings.offA._id, slot);
    assert.equal(await Notification.countDocuments({ type: "ASSIGNED_COURSE_OFFERING_UPDATED" }), 6);

    const removable = fixture.offerings.offA.groups[3];
    await models.CourseOffering.updateOne({ _id: fixture.offerings.offA._id }, { $set: {
      "groups.3.assignedStudentCount": 0,
      eligibleGroups: [1, 2, 3].map((number) => ({ major: "CS", semester: 5, studyGroup: String(number) })),
    } }, { runValidators: true });
    await deleteCourseOfferingGroup(fixture.offerings.offA._id, removable._id);
    assert.equal(await Notification.countDocuments({ type: "ASSIGNED_COURSE_OFFERING_UPDATED" }), 9);

    await assert.rejects(updateCourse(new mongoose.Types.ObjectId(), { name: "Missing course" }), { statusCode: 404 });
    assert.equal(await Notification.countDocuments({ type: "LINKED_COURSE_UPDATED" }), 3);
    console.log("PASS linked course, term, and offering recipients; unchanged repeats and failed update");
  } finally {
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
