const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const express = require("express");
const jwt = require("jsonwebtoken");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Installment = require("../../src/models/Installment");
const WalletTransaction = require("../../src/models/WalletTransaction");
const Notification = require("../../src/models/Notification");
const { availableFinancialActions } = require("../../src/services/financialAdjustmentRules");
const { validateFinancialAdjustmentBody } = require("../../src/validators/financialRecordValidator");
const { activatedExtraHoursByCourse, addEligibleAdvisingCourse } = require("../../src/services/advisingStudentService");
const financialRoutes = require("../../src/routes/financialRecordRoutes");
const advisingRoutes = require("../../src/routes/advisingStudentRoutes");

let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };

(async () => {
  await check("reason validation rejects blanks, oversized values and client-owned amounts", async () => {
    const validate = (body) => {
      let status = 200;
      validateFinancialAdjustmentBody({ body }, { status(code) { status = code; return this; }, json() {} }, () => {});
      return status;
    };
    assert.equal(validate({ reason: "Cancelled at student's request" }), 200);
    for (const body of [{}, { reason: " " }, { reason: "x".repeat(2001) }, { reason: ["bad"] }, { reason: "valid", amount: 1 }]) assert.equal(validate(body), 400);
    assert.deepEqual(availableFinancialActions({ amount: 0 }, null), []);
  });
  if (!process.argv.includes("--integration")) { console.log("Add --integration for transaction/API tests, and --ui for browser tests."); return; }
  const databaseName = `fa_${randomUUID().replaceAll("-", "")}`;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomUUID();
  let server;
  let replica;
  try {
    const uri = process.argv.includes("--memory")
      ? (replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } })).getUri(databaseName)
      : process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
    if (!uri) throw new Error("Set TEST_MONGODB_URI or pass --memory to use an isolated in-memory replica set.");
    await mongoose.connect(uri, { dbName: databaseName, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName); console.log(`Isolated database: ${databaseName}`);
    let serial = 0;
    const makeUser = (role, extra = {}) => User.create({ username: `adjust-${++serial}`, fullName: `Adjustment ${role}`,
      email: `adjust-${serial}@${role === "STUDENT" ? "student." : ""}guc.edu.eg`, role, passwordHash: "test-only", ...extra });
    const coordinator = await makeUser("COORDINATOR");
    const administrator = await makeUser("ADMINISTRATOR");
    const advisorUser = await makeUser("ADVISOR");
    const advisor = await Advisor.create({ user: advisorUser._id });
    const inactive = await makeUser("COORDINATOR", { accountStatus: "INACTIVE" });
    const now = Date.now(); const day = 86400000;
    const term = await AcademicTerm.create({ academicYear: "2026/2027", season: "WINTER",
      termStartDate: new Date(now - 10 * day), termEndDate: new Date(now + 150 * day), teachingStartDate: new Date(now), teachingEndDate: new Date(now + 100 * day),
      registrationStartDate: new Date(now - 10 * day), registrationEndDate: new Date(now + 20 * day),
      advisingStartDate: new Date(now - day), advisingDeadline: new Date(now + 20 * day), wholeScheduleSwapDeadline: new Date(now + 20 * day) });
    const offered = [];
    for (const [index, hours] of [8, 8, 8, 4, 2].entries()) {
      const course = await Course.create({ code: `ADJT ${101 + index}`, name: `Adjustment Course ${index}`, creditHours: hours,
        lectureHours: hours, courseType: "CORE", faculty: "MET", majors: ["CS"], recommendedSemester: 7, offeringSeasons: ["WINTER"] });
      const offering = await CourseOffering.create({ course: course._id, academicTerm: term._id, publicationStatus: "PUBLISHED",
        instructors: [{ fullName: "Test Doctor", email: "adjust.doctor@guc.edu.eg", role: "DOCTOR" }],
        eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
        groups: Array.from({ length: hours / 2 }, (_, slot) => ({ type: "LECTURE", major: "CS", groupNumber: 1,
          day: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY"][slot], startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30 })) });
      offered.push({ course, offering });
    }
    const target = offered[4];
    const makeFixture = async ({ method = "WALLET", scheduleStatus, legacy = false, withoutExtra = false,
      withoutInstallment = false, recordChanges = {}, requestChanges = {} } = {}) => {
      const user = await makeUser("STUDENT");
      const student = await Student.create({ user: user._id, studentId: `64-${String(serial).padStart(5, "0")}`, studentType: "ADVISING",
        faculty: "MET", major: "CS", currentSemester: 7, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", walletBalance: 500 });
      const deferred = method === "DEFERRED";
      const reference = `ADJUST-${student.studentId}`;
      const request = await ExtraHoursRequest.create({ student: student._id, requestingAdvisor: advisor._id, academicTerm: term._id,
        requestedItems: [{ course: target.course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
        totalRequestedHours: 2, totalCost: 1600, standardCreditHourAllowance: 28, totalAllowedCreditHours: 30,
        eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 28, resultingCreditHours: 30, maximumCreditHours: 31, eligible: true },
        decisionStatus: "APPROVED", decidedBy: coordinator._id, decidedAt: new Date(), settlementOption: method,
        settlementStatus: deferred ? "DEFERRED_TO_NEXT_INSTALLMENT" : "PAID",
        ...(deferred ? { deferredCharge: { installmentReference: reference, amount: 1600, confirmedAt: new Date(), status: "OUTSTANDING" } } : {}), ...requestChanges });
      const record = await FinancialRecord.create({ student: student._id, extraHoursRequest: request._id,
        recordType: deferred ? "DEFERRED_CHARGE" : "CHARGE", amount: 1600, settlementOption: method, status: deferred ? "OUTSTANDING" : "PAID",
        ...(deferred ? { deferredChargeReference: reference } : { transactionReference: reference }), relevantDate: new Date(), ...recordChanges });
      if (deferred && !withoutInstallment) await Installment.create({ student: student._id, academicTerm: term._id, reference,
        dueDate: new Date(now + 40 * day), baseAmount: 9000,
        deferredCharges: [{ financialRecord: record._id, extraHoursRequest: request._id, amount: record.amount }],
      });
      let schedule;
      if (scheduleStatus) {
        const entries = offered.slice(0, 4).map(({ course, offering }) => ({ course: course._id, courseOffering: offering._id, creditHours: course.creditHours }));
        if (!withoutExtra) entries.push({ course: target.course._id, courseOffering: target.offering._id, creditHours: 2,
          addedThroughExtraHours: true, ...(!legacy ? { extraHoursRequest: request._id } : {}) });
        schedule = await Schedule.create({ student: student._id, academicTerm: term._id, scheduleType: "ADVISING", status: scheduleStatus,
          entries, registeredCreditHours: withoutExtra ? 28 : 30, ...(scheduleStatus === "PROCESSED" ? { processedAt: new Date() } : {}) });
      }
      return { user, student, request, record, schedule };
    };
    const app = express(); app.use(express.json()); app.use("/api/financial-records", financialRoutes); app.use("/api/advising-students", advisingRoutes);
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = (user, role = user.role) => jwt.sign({ id: String(user._id), role }, process.env.JWT_SECRET);
    const perform = async (fixture, action = "refund", actor = coordinator, body = { reason: "Cancelled at student's request" }, role) => {
      const response = await fetch(`${baseUrl}/api/financial-records/${fixture.record._id}/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(actor ? { Authorization: `Bearer ${token(actor, role)}` } : {}) }, body: JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() };
    };
    const state = async (fixture) => JSON.parse(JSON.stringify(await Promise.all([
      Student.findById(fixture.student._id).lean(), ExtraHoursRequest.findById(fixture.request._id).lean(),
      FinancialRecord.find({ extraHoursRequest: fixture.request._id }).sort({ _id: 1 }).lean(),
      WalletTransaction.find({ student: fixture.student._id }).sort({ _id: 1 }).lean(),
      Schedule.find({ student: fixture.student._id }).lean(),
      Installment.find({ student: fixture.student._id }).lean(),
    ])));
    await check("wallet and gateway payments refund once into the wallet with linked actor/reason history", async () => {
      for (const [method, actor] of [["WALLET", coordinator], ["GATEWAY", administrator]]) {
        const fixture = await makeFixture({ method });
        const result = await perform(fixture, "refund", actor);
        assert.equal(result.status, 200); assert.equal(result.data.walletBalance, 2100);
        const [student, request, records, transactions] = await state(fixture);
        assert.equal(student.walletBalance, 2100); assert.equal(request.settlementStatus, "REFUNDED");
        assert.equal(records.find((row) => row._id === String(fixture.record._id)).status, "REFUNDED");
        const audit = records.find((row) => row.recordType === "REFUND");
        assert.equal(audit.settlementOption, "WALLET"); assert.equal(audit.reversedFrom, String(fixture.record._id)); assert.equal(audit.createdBy, String(actor._id));
        assert.equal(audit.reversalReason, "Cancelled at student's request"); assert.equal(transactions.length, 1); assert.equal(transactions[0].type, "REFUND_CREDIT");
        assert.equal(transactions[0].balanceAfterTransaction, 2100); assert.equal(transactions[0].amount, 1600);
        assert.equal(await Notification.countDocuments({ recipient: advisorUser._id, type: "EXTRA_HOURS_REFUNDED_ADVISOR",
          "relatedEntity.entityId": audit._id }), 1);
        assert.equal((await perform(fixture, "refund", actor)).status, 409);
        assert.equal(await Notification.countDocuments({ recipient: advisorUser._id, type: "EXTRA_HOURS_REFUNDED_ADVISOR",
          "relatedEntity.entityId": audit._id }), 1);
        assert.deepEqual(await state(fixture), [student, request, records, transactions, [], []]);
      }
    });
    await check("unpaid deferred cancellation removes the installment obligation without any wallet credit", async () => {
      const fixture = await makeFixture({ method: "DEFERRED" });
      assert.equal((await perform(fixture, "cancel-deferred", administrator)).status, 200);
      const [student, request, records, transactions] = await state(fixture);
      assert.equal(student.walletBalance, 500); assert.equal(request.deferredCharge.status, "REMOVED"); assert.equal(request.settlementStatus, "CANCELLED");
      assert.equal(transactions.length, 0); assert.equal(records.length, 2);
      assert.equal(records.find((row) => row._id === String(fixture.record._id)).status, "CANCELLED");
      const audit = records.find((row) => row.recordType === "REVERSAL");
      assert.equal(audit.status, "CANCELLED"); assert.equal(audit.reversedFrom, String(fixture.record._id));
      assert.equal(audit.deferredChargeReference, fixture.record.deferredChargeReference);
      const installment = await Installment.findOne({ student: fixture.student._id, reference: fixture.record.deferredChargeReference }).lean();
      assert.equal(installment.deferredCharges.length, 0); assert.equal(installment.deferredChargeTotal, 0); assert.equal(installment.totalAmount, 9000);
      assert.equal(await Notification.countDocuments({ recipient: fixture.user._id, type: "DEFERRED_CHARGE_CANCELLED",
        "relatedEntity.entityId": audit._id }), 1);
      assert.equal(await Notification.countDocuments({ recipient: advisorUser._id, type: "DEFERRED_CHARGE_CANCELLED",
        "relatedEntity.entityId": audit._id }), 1);
      assert.equal((await perform(fixture, "cancel-deferred")).status, 409);
    });
    await check("unassigned deferred charges can be cancelled before an installment is created", async () => {
      const fixture = await makeFixture({ method: "DEFERRED", withoutInstallment: true,
        requestChanges: { deferredCharge: { amount: 1600, confirmedAt: new Date(), status: "OUTSTANDING" } },
        recordChanges: { deferredChargeReference: null } });
      assert.equal(await Installment.countDocuments({ student: fixture.student._id }), 0);
      assert.equal((await perform(fixture, "cancel-deferred", administrator)).status, 200);
      const [request, record, reversals, installments] = await Promise.all([
        ExtraHoursRequest.findById(fixture.request._id).lean(),
        FinancialRecord.findById(fixture.record._id).lean(),
        FinancialRecord.find({ reversedFrom: fixture.record._id }).lean(),
        Installment.find({ student: fixture.student._id }).lean(),
      ]);
      assert.equal(request.settlementStatus, "CANCELLED");
      assert.equal(request.deferredCharge.status, "REMOVED");
      assert.equal(record.status, "CANCELLED");
      assert.equal(reversals.length, 1);
      assert.equal(reversals[0].deferredChargeReference, undefined);
      assert.deepEqual(installments, []);
      assert.equal((await perform(fixture, "cancel-deferred", administrator)).status, 409);
    });
    await check("simultaneous staff submissions cannot refund twice or cancel twice", async () => {
      for (const method of ["WALLET", "DEFERRED"]) {
        const fixture = await makeFixture({ method }); const action = method === "WALLET" ? "refund" : "cancel-deferred";
        const results = await Promise.all([perform(fixture, action, coordinator), perform(fixture, action, administrator)]);
        assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
        assert.equal(await FinancialRecord.countDocuments({ reversedFrom: fixture.record._id }), 1);
        assert.equal(await WalletTransaction.countDocuments({ student: fixture.student._id }), method === "WALLET" ? 1 : 0);
      }
    });
    await check("unapplied additions are removed, totals/version refreshed, and surviving approvals preserve their courses", async () => {
      for (const legacy of [false, true]) {
        const fixture = await makeFixture({ scheduleStatus: "READY_FOR_STUDENT_REVIEW", legacy });
        const beforeOffers = JSON.stringify(await CourseOffering.find({}).sort({ _id: 1 }).lean());
        const response = await perform(fixture);
        assert.equal(response.status, 200); assert.deepEqual(response.data.removedCourseIds, [String(target.course._id)]);
        const schedule = await Schedule.findById(fixture.schedule._id).lean();
        assert.equal(schedule.entries.length, 4); assert.equal(schedule.registeredCreditHours, 28); assert.equal(schedule.status, "DRAFT");
        assert.equal(schedule.version, fixture.schedule.version + 1);
        assert.equal(JSON.stringify(await CourseOffering.find({}).sort({ _id: 1 }).lean()), beforeOffers);
        const request = await ExtraHoursRequest.findById(fixture.request._id).lean();
        assert.equal(activatedExtraHoursByCourse([request], { hours: 28, probation: false, bachelorProject: false }).size, 0);
      }
      const fixture = await makeFixture({ scheduleStatus: "DRAFT" });
      const replacement = await ExtraHoursRequest.create({ ...fixture.request.toObject(), _id: new mongoose.Types.ObjectId() });
      assert.equal((await perform(fixture)).status, 200);
      const schedule = await Schedule.findById(fixture.schedule._id).lean();
      assert.equal(schedule.entries.length, 5); assert.equal(String(schedule.entries[4].extraHoursRequest), String(replacement._id));
    });
    await check("processed schedules do not gate the action and applied entries remain intact", async () => {
      const fixture = await makeFixture({ scheduleStatus: "PROCESSED" });
      const before = JSON.stringify(await Schedule.findById(fixture.schedule._id).lean());
      assert.equal((await perform(fixture)).status, 200);
      assert.equal(JSON.stringify(await Schedule.findById(fixture.schedule._id).lean()), before);
      assert.equal((await ExtraHoursRequest.findById(fixture.request._id)).settlementStatus, "REFUNDED");
    });
    await check("course addition persists approval provenance, and revocation prevents a later extra-hours addition", async () => {
      const fixture = await makeFixture({ scheduleStatus: "DRAFT", withoutExtra: true });
      await addEligibleAdvisingCourse({ id: String(coordinator._id), role: "COORDINATOR" }, fixture.student.studentId,
        { academicTerm: String(term._id), courseOffering: String(target.offering._id), version: fixture.schedule.version });
      const schedule = await Schedule.findById(fixture.schedule._id).lean();
      assert.equal(String(schedule.entries[4].extraHoursRequest), String(fixture.request._id));
      assert.equal((await perform(fixture)).status, 200);
      const updated = await Schedule.findById(fixture.schedule._id).lean();
      await assert.rejects(addEligibleAdvisingCourse({ id: String(coordinator._id), role: "COORDINATOR" }, fixture.student.studentId,
        { academicTerm: String(term._id), courseOffering: String(target.offering._id), version: updated.version }), /requires an activated extra-hours approval/);
    });
    await check("simultaneous course addition and refund leave no unapplied revoked course behind", async () => {
      const fixture = await makeFixture({ scheduleStatus: "DRAFT", withoutExtra: true });
      const results = await Promise.allSettled([
        addEligibleAdvisingCourse({ id: String(coordinator._id), role: "COORDINATOR" }, fixture.student.studentId,
          { academicTerm: String(term._id), courseOffering: String(target.offering._id), version: fixture.schedule.version }),
        perform(fixture),
      ]);
      assert.equal(results[1].status, "fulfilled"); assert.equal(results[1].value.status, 200);
      if (results[0].status === "rejected") assert.equal(results[0].reason.statusCode, 409);
      const schedule = await Schedule.findById(fixture.schedule._id).lean();
      assert.equal(schedule.entries.length, 4); assert.equal(schedule.registeredCreditHours, 28);
      assert.equal((await Student.findById(fixture.student._id)).walletBalance, 2100);
    });
    await check("invalid states, mismatched amounts, references, owners and pre-existing reversals never credit a wallet", async () => {
      const cases = [
        { recordChanges: { status: "PENDING" } }, { recordChanges: { status: "FAILED" } }, { recordChanges: { recordType: "REFUND" } },
        { recordChanges: { amount: 10 } }, { method: "DEFERRED", requestChanges: { deferredCharge: { status: "SETTLED", amount: 1600, installmentReference: "wrong" } } },
      ];
      for (const options of cases) {
        const fixture = await makeFixture(options); const before = await state(fixture);
        assert.equal((await perform(fixture, options.method === "DEFERRED" ? "cancel-deferred" : "refund")).status, 409);
        assert.deepEqual(await state(fixture), before);
      }
      const fixture = await makeFixture(); const other = await makeFixture();
      await FinancialRecord.updateOne({ _id: fixture.record._id }, { $set: { student: other.student._id } });
      assert.equal((await perform(fixture)).status, 409);
      const already = await makeFixture();
      await FinancialRecord.create({ student: already.student._id, extraHoursRequest: already.request._id,
        recordType: "REFUND", amount: 1600, settlementOption: "WALLET", status: "REFUNDED", reversedFrom: already.record._id });
      assert.equal((await perform(already)).status, 409); assert.equal((await Student.findById(already.student._id)).walletBalance, 500);
    });
    await check("authorization, invalid body and identifiers reject requests without writes", async () => {
      const fixture = await makeFixture(); const before = await state(fixture);
      assert.equal((await perform(fixture, "refund", null)).status, 401);
      for (const actor of [advisorUser, fixture.user, inactive]) assert.equal((await perform(fixture, "refund", actor)).status, 403);
      assert.equal((await perform(fixture, "refund", fixture.user, { reason: "test" }, "COORDINATOR")).status, 403);
      for (const body of [{}, { reason: " " }, { reason: "x".repeat(2001) }, { reason: "test", amount: 10 }]) assert.equal((await perform(fixture, "refund", coordinator, body)).status, 400);
      assert.equal((await perform({ record: { _id: "bad" } })).status, 400);
      assert.equal((await perform({ record: { _id: new mongoose.Types.ObjectId() } })).status, 404);
      assert.deepEqual(await state(fixture), before);
    });
    await check("transaction rollback restores balances, charge/request states and history after failures", async () => {
      const fixture = await makeFixture(); const before = await state(fixture);
      const originalSave = WalletTransaction.prototype.save; const originalLog = console.error;
      try {
        console.error = () => {}; WalletTransaction.prototype.save = async () => { throw new Error("simulated write failure"); };
        assert.equal((await perform(fixture)).status, 500);
      } finally { WalletTransaction.prototype.save = originalSave; console.error = originalLog; }
      assert.deepEqual(await state(fixture), before);
      const deferred = await makeFixture({ method: "DEFERRED", scheduleStatus: "DRAFT" }); const snapshot = await state(deferred);
      const originalUpdate = Schedule.updateOne;
      try {
        console.error = () => {}; Schedule.updateOne = async () => { throw new Error("simulated schedule failure"); };
        assert.equal((await perform(deferred, "cancel-deferred")).status, 500);
      } finally { Schedule.updateOne = originalUpdate; console.error = originalLog; }
      assert.deepEqual(await state(deferred), snapshot);
    });
    if (process.argv.includes("--ui")) {
      const { runFinancialAdjustmentUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteFinancialAdjustments.mjs")));
      await runFinancialAdjustmentUi({ baseUrl, coordinator, administrator, token, makeFixture, check });
    }
    console.log(`${passed} financial-adjustment checks passed.`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName && /^fa_[a-f0-9]{32}$/.test(databaseName)) {
        for (const Model of Object.values(mongoose.models)) { await Model.deleteMany({}); assert.equal(await Model.countDocuments({}), 0); }
        console.log(`Removed and verified all test documents in ${databaseName}.`);
      }
    } finally { await mongoose.disconnect(); }
    if (replica) await replica.stop();
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
