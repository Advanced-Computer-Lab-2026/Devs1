const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { startDb, stopDb, buildApp, bearer, seed } = require("./helpers/bachelorStudentDetailsFixtures");
const Notification = require("../../src/models/Notification");
const Cursor = require("../../src/models/AdminNotificationCursor");
const User = require("../../src/models/User");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const Activity = require("../../src/models/ScheduleActivity");
const BachelorProject = require("../../src/models/BachelorProject");
const BachelorOffering = require("../../src/models/BachelorOffering");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const { startAdminNotificationJob, backfillAdminNotifications, cleanHistoricalAdminMessages } = require("../../src/services/adminNotificationService");

async function until(check, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw Error(`Timed out: ${label}`);
}

(async () => {
  await startDb();
  let job;
  try {
    const fixtures = await seed();
    await Notification.syncIndexes();
    await Cursor.syncIndexes();
    const adminId = fixtures.viewers.admin.id;
    const second = await User.create({ username: "admin-notifications-second", fullName: "Second Admin", email: "second-admin@guc.edu.eg", role: "ADMINISTRATOR", passwordHash: "isolated-test" });
    await User.create({ username: "admin-notifications-inactive", fullName: "Inactive Admin", email: "inactive-admin@guc.edu.eg", role: "ADMINISTRATOR", accountStatus: "INACTIVE", passwordHash: "isolated-test" });
    const activity = await Activity.create({ student: fixtures.students.s1._id, schedule: fixtures.schedules.sch1._id,
      action: "PROCESSED", scheduleVersion: 2, occurredAt: new Date("2026-10-01T10:00:00Z"),
      staff: { user: fixtures.viewers.advisor.id, role: "ADVISOR", fullName: "Assigned Advisor", email: "assigned@guc.edu.eg" } });
    const entityCounts = await Promise.all([User, Student, Course, Schedule, CourseOffering].map((model) => model.countDocuments()));
    await backfillAdminNotifications(adminId);
    const count = await Notification.countDocuments({ recipient: adminId });
    assert(count > 0);
    await Promise.all([backfillAdminNotifications(adminId), backfillAdminNotifications(adminId)]);
    assert.equal(await Notification.countDocuments({ recipient: adminId }), count);
    assert.deepEqual(await Promise.all([User, Student, Course, Schedule, CourseOffering].map((model) => model.countDocuments())), entityCounts);
    const historical = await Notification.findOne({ recipient: adminId, "relatedEntity.entityId": activity._id }).lean();
    assert.equal(historical.createdAt.toISOString(), "2026-10-01T10:00:00.000Z");
    assert.equal(await Notification.countDocuments({ message: /not a reconstructed change/ }), 0);
    const old = await Notification.create({ recipient: adminId, type: "ADMIN_HISTORICAL_COURSE", title: "Old course summary",
      message: "Saved-record summary (not a reconstructed change): Course details.", channels: ["IN_APP"], isRead: true,
      readAt: new Date("2026-10-01T12:00:00Z"), createdAt: new Date("2026-10-01T10:00:00Z") });
    assert.equal(await cleanHistoricalAdminMessages(), 1);
    assert.equal(await cleanHistoricalAdminMessages(), 0);
    const cleaned = await Notification.findById(old._id).lean();
    assert.equal(cleaned.message, "Saved-record summary: Course details.");
    assert.equal(cleaned.createdAt.toISOString(), old.createdAt.toISOString());
    assert.equal(cleaned.updatedAt.toISOString(), old.updatedAt.toISOString());
    assert.equal(cleaned.isRead, true);
    assert.equal(cleaned.readAt.toISOString(), "2026-10-01T12:00:00.000Z");
    const errors = [];
    job = startAdminNotificationJob({ logger: { error: (...args) => errors.push(args.join(" ")) } });
    await job.ready;
    await until(() => Cursor.exists({ _id: `history:${second._id}`, completedAt: { $exists: true } }), "second admin backfill");
    const offering = fixtures.offerings.offA;
    const group = offering.groups[0];
    const initial = group.assignedStudentCount;
    const session = await mongoose.startSession();
    session.startTransaction();
    await CourseOffering.updateOne({ _id: offering._id }, { $inc: { "groups.0.assignedStudentCount": 1 } }, { session, runValidators: true });
    await session.abortTransaction();
    await session.endSession();
    const liveQuery = { type: "ADMIN_COURSE_OFFERING_CHANGED", recipient: adminId };
    assert.equal(await Notification.countDocuments(liveQuery), 0);
    await CourseOffering.updateOne({ _id: offering._id }, { $inc: { "groups.0.assignedStudentCount": 1 } }, { runValidators: true });
    await until(() => Notification.exists(liveQuery), "committed enrollment notification");
    const enrollment = await Notification.findOne(liveQuery).lean();
    assert.match(enrollment.title, /enrollment updated/);
    assert(enrollment.message.includes(`${initial + 1}/${group.maximumCapacity} places occupied`));
    assert(enrollment.message.includes(fixtures.courses.cA.code));
    const changed = await CourseOffering.findById(offering._id);
    assert.equal(changed.groups[0].maximumCapacity, group.maximumCapacity);
    await until(() => Notification.exists({ ...liveQuery, recipient: second._id }), "second administrator enrollment notification");
    await CourseOffering.updateOne({ _id: offering._id }, { $inc: { "groups.0.assignedStudentCount": -1 } }, { runValidators: true });
    await Course.updateOne({ _id: fixtures.courses.cA._id }, { $set: { name: "Updated catalogue title" } }, { runValidators: true });
    await AcademicTerm.updateOne({ _id: fixtures.term._id }, { $set: { advisingDeadline: new Date(Date.now() + 5 * 86400000) } }, { runValidators: true });
    await Student.updateOne({ _id: fixtures.students.s1._id }, { $set: { currentSemester: 6 } }, { runValidators: true });
    await User.updateOne({ _id: fixtures.viewers.student1.id }, { $set: { accountStatus: "INACTIVE" } }, { runValidators: true });
    await AdvisorAssignment.updateOne({ student: fixtures.students.s1._id }, { $set: { status: "ENDED", endedAt: new Date() } }, { runValidators: true });
    await Schedule.updateOne({ _id: fixtures.schedules.sch1._id }, { $set: { status: "PROCESSED" } }, { runValidators: true });
    const project = await BachelorProject.create({ code: "BP-999", title: "Notification test project", description: "A genuine isolated test project.", supervisor: { fullName: "Test Supervisor", email: "supervisor@guc.edu.eg" }, majors: ["CS"] });
    const bachelor = await BachelorOffering.create({ bachelorProject: project._id, academicTerm: fixtures.term._id, meetings: [{ day: "SUNDAY", startTime: "08:15", endTime: "09:45", location: "H1" }] });
    await BachelorOffering.updateOne({ _id: bachelor._id }, { $set: { assignedStudent: fixtures.students.s1._id } }, { runValidators: true });
    const assignment = await AdvisorAssignment.findOne({ student: fixtures.students.s1._id });
    const extra = await ExtraHoursRequest.create({ student: fixtures.students.s1._id, requestingAdvisor: assignment.advisor, academicTerm: fixtures.term._id,
      requestedItems: [{ course: fixtures.courses.cX._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2, standardCreditHourAllowance: 30, totalAllowedCreditHours: 32, totalCost: 1600,
      eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: true, currentCreditHours: 30, resultingCreditHours: 32, maximumCreditHours: 34, eligible: true },
      decisionStatus: "APPROVED", settlementStatus: "PAID" });
    const financial = await FinancialRecord.create({ student: fixtures.students.s1._id, extraHoursRequest: extra._id, recordType: "CHARGE", amount: 1600, settlementOption: "WALLET", status: "PAID" });
    const financeUrl = "/api/financial-records/adjustment-counts";
    const financeApi = request(buildApp());
    const loadReview = (viewer) => financeApi.get(financeUrl).set("Authorization", bearer(viewer));
    const review = await loadReview(fixtures.viewers.admin);
    assert.equal(review.status, 200);
    assert.deepEqual(review.body, { refunds: 1, deferredCancellations: 0 });
    assert.equal((await loadReview(fixtures.viewers.coordinator)).status, 403);
    assert.equal((await financeApi.get(financeUrl)).status, 401);
    assert.equal((await FinancialRecord.findById(financial._id)).status, "PAID");
    await FinancialRecord.updateOne({ _id: financial._id }, { $set: { status: "REFUNDED" } }, { runValidators: true });
    const updatedReview = await loadReview(fixtures.viewers.admin);
    assert.deepEqual(updatedReview.body, { refunds: 0, deferredCancellations: 0 });
    for (const type of ["COURSE", "ACADEMIC_TERM", "STUDENT", "USER", "ADVISOR_ASSIGNMENT", "SCHEDULE", "BACHELOR_PROJECT", "BACHELOR_OFFERING", "FINANCIAL_RECORD"]) {
      await until(() => Notification.exists({ recipient: adminId, type: `ADMIN_${type}_CHANGED` }), type);
    }
    await until(async () => await Notification.countDocuments(liveQuery) === 2, "enrollment decrease");
    const transient = await Course.create({ code: "TEST999", name: "Transient course", courseType: "CORE", lectureHours: 2, creditHours: 2 });
    await Course.deleteOne({ _id: transient._id });
    await until(() => Notification.exists({ recipient: adminId, type: "ADMIN_COURSE_DELETED", "relatedEntity.entityId": transient._id }), "deletion");
    const beforePasswordChange = await Notification.countDocuments({ recipient: adminId, type: "ADMIN_USER_CHANGED" });
    await User.updateOne({ _id: fixtures.viewers.advisor.id }, { $set: { passwordHash: "must-not-appear" } });
    await Course.updateOne({ _id: fixtures.courses.cA._id }, { $set: { name: "After password change" } }, { runValidators: true });
    await until(() => Notification.exists({ recipient: adminId, message: /After password change/ }), "stream drained");
    assert.equal(await Notification.countDocuments({ recipient: adminId, type: "ADMIN_USER_CHANGED" }), beforePasswordChange);
    const app = buildApp();
    const get = (viewer) => request(app).get("/api/notifications").set("Authorization", bearer(viewer));
    assert.equal((await request(app).get("/api/notifications")).status, 401);
    const response = await get(fixtures.viewers.admin);
    assert.equal(response.status, 200);
    assert(response.body.notifications.every((item) => item.recipient === adminId));
    assert(!JSON.stringify(response.body).includes("must-not-appear"));
    const studentResponse = await get(fixtures.viewers.student2);
    assert(studentResponse.body.notifications.every((item) => !item.type.startsWith("ADMIN_")));
    const read = await request(app).patch(`/api/notifications/${enrollment._id}/read`).set("Authorization", bearer(fixtures.viewers.admin));
    assert.equal(read.status, 200);
    assert.equal((await Notification.findById(enrollment._id)).isRead, true);
    assert.equal((await request(app).patch(`/api/notifications/${enrollment._id}/read`).set("Authorization", bearer(fixtures.viewers.coordinator))).status, 404);
    await job.stop(); job = null;
    const beforeRestart = await Notification.countDocuments({ recipient: adminId });
    await Course.updateOne({ _id: fixtures.courses.cB._id }, { $set: { name: "Changed while worker stopped" } }, { runValidators: true });
    job = startAdminNotificationJob({ logger: { error: (...args) => errors.push(args.join(" ")) } });
    await job.ready;
    await until(() => Notification.exists({ recipient: adminId, message: /Changed while worker stopped/ }), "durable resume");
    assert.equal(await Notification.countDocuments({ recipient: adminId }), beforeRestart + 1);
    assert.equal((await Notification.findById(enrollment._id)).isRead, true);
    assert.deepEqual(errors, []);
    console.log("PASS: historical backfill and dates, idempotence, committed/aborted enrollment updates, entity changes/deletions, all active admins, secret exclusion, notification ownership/read state and restart recovery; disposable replica set only.");
  } finally { await job?.stop(); await stopDb(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
