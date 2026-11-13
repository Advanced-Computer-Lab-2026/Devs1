// Requirement 93 and extra-hours notification integration; isolated in-memory replica set only.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Installment = require("../../src/models/Installment");
const WalletTransaction = require("../../src/models/WalletTransaction");
const Notification = require("../../src/models/Notification");
const { activatedExtraHoursByCourse } = require("../../src/services/advisingStudentService");
const { findProcessingBlockers } = require("../../src/services/advisingScheduleProcessingService");
const { availableFinancialActions } = require("../../src/services/financialAdjustmentRules");
const { renderExtraHoursReceiptPdf } = require("../../src/services/extraHoursReceiptPdfService");
const advisingRoutes = require("../../src/routes/advisingStudentRoutes");
const coordinatorRoutes = require("../../src/routes/coordinatorRoutes");

let passed = 0;
const check = async (name, run) => { await run(); passed += 1; console.log(`PASS ${name}`); };
const create = (Model, input) => new Model(input).save();

(async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalEnvironment = process.env.NODE_ENV;
  process.env.JWT_SECRET = randomUUID();
  process.env.NODE_ENV = "test";
  let replica;
  let server;
  try {
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
    await mongoose.connect(replica.getUri("req93_deferred"));
    await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

    let serial = 0;
    const makeUser = (role, name) => {
      const username = `r93-${++serial}`;
      return create(User, { username, fullName: name,
        email: `${username}${role === "STUDENT" ? "@student.guc.edu.eg" : "@guc.edu.eg"}`,
        passwordHash: "test-only-hash", role, accountStatus: "ACTIVE" });
    };
    const [ownerUser, otherUser, uiOwnerUser, advisorUser, coordinatorUser] = await Promise.all([
      makeUser("STUDENT", "Deferred Owner"), makeUser("STUDENT", "Other Student"),
      makeUser("STUDENT", "Unassigned Deferred UI Owner"),
      makeUser("ADVISOR", "Requesting Advisor"), makeUser("COORDINATOR", "Coordinator"),
    ]);
    const makeStudent = (user, studentId) => create(Student, { user: user._id, studentId, studentType: "ADVISING",
      faculty: "MET", major: "CS", currentSemester: 5, gpa: 2.2,
      academicStanding: "GOOD_ACADEMIC_STANDING", walletBalance: 5000 });
    const [owner, other, uiOwner] = await Promise.all([
      makeStudent(ownerUser, "64-93001"), makeStudent(otherUser, "64-93002"), makeStudent(uiOwnerUser, "64-93003"),
    ]);
    const advisor = await create(Advisor, { user: advisorUser._id, advisingSystemStatus: "ACTIVE" });
    const now = new Date();
    const term = await create(AcademicTerm, {
      academicYear: "2026/2027", season: "WINTER",
      termStartDate: new Date(now.getTime() - 10 * 86400000), termEndDate: new Date(now.getTime() + 150 * 86400000),
      teachingStartDate: new Date(now.getTime() - 5 * 86400000), teachingEndDate: new Date(now.getTime() + 120 * 86400000),
      registrationStartDate: new Date(now.getTime() - 20 * 86400000), registrationEndDate: new Date(now.getTime() + 10 * 86400000),
      advisingStartDate: new Date(now.getTime() - 10 * 86400000), advisingDeadline: new Date(now.getTime() + 20 * 86400000),
      wholeScheduleSwapDeadline: new Date(now.getTime() + 140 * 86400000),
    });
    const course = await create(Course, { code: "CSEN 930", name: "Deferred Course", creditHours: 2,
      lectureHours: 2, courseType: "CORE", majors: ["CS"] });
    const makeRequest = (student, overrides = {}) => create(ExtraHoursRequest, {
      student: student._id, requestingAdvisor: advisor._id, academicTerm: term._id,
      requestedItems: [{ course: course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2, standardCreditHourAllowance: 20, totalAllowedCreditHours: 22, totalCost: 1600,
      eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false,
        graduatingWithinOneYear: false, currentCreditHours: 20, resultingCreditHours: 22,
        maximumCreditHours: 23, eligible: true, reasons: [] },
      ...overrides,
    });
    const request = await makeRequest(owner);
    const earliestInstallment = await create(Installment, { student: owner._id, academicTerm: term._id,
      reference: "INST-930-EARLIEST", dueDate: new Date(now.getTime() + 20 * 86400000), baseAmount: 7000 });
    await create(Installment, { student: owner._id, academicTerm: term._id,
      reference: "INST-930-LATER", dueDate: new Date(now.getTime() + 40 * 86400000), baseAmount: 9000 });
    const noInstallmentRequest = await makeRequest(other, {
      decisionStatus: "APPROVED", decidedBy: coordinatorUser._id, decidedAt: now,
      decisionNote: "Approved", settlementStatus: "AWAITING_PAYMENT_CHOICE", settlementIntent: "NEXT_INSTALLMENT",
    });
    const pendingPayNowRequest = await makeRequest(other, {
      decisionStatus: "APPROVED", decidedBy: coordinatorUser._id, decidedAt: now,
      decisionNote: "Approved", settlementStatus: "AWAITING_PAYMENT_CHOICE", settlementIntent: "PAY_NOW",
    });

    const app = express();
    app.use(express.json());
    app.use("/api/advising-students", advisingRoutes);
    app.use("/api/coordinator", coordinatorRoutes);
    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET);
    const call = async (user, path, options = {}) => {
      const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: { ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(user ? { Authorization: `Bearer ${token(user)}` } : {}), ...options.headers },
      });
      return { status: response.status, data: await response.json() };
    };
    const choosePath = (id) => `/api/advising-students/me/extra-hours-requests/${id}/settlement-choice`;
    const confirmPath = (id) => `/api/advising-students/me/extra-hours-requests/${id}/deferred-charge/confirm`;

    await check("Coordinator decision leaves an approved request blocked until settlement choice", async () => {
      const response = await call(coordinatorUser, `/api/coordinator/extra-hours-requests/${request._id}/decision`, {
        method: "PATCH", body: JSON.stringify({ status: "APPROVED", responseNote: "Approved for settlement." }),
      });
      assert.equal(response.status, 200);
      assert.equal(response.data.decision.status, "APPROVED");
      assert.deepEqual((await findProcessingBlockers(owner, term)).map((blocker) => blocker.type), ["PAYMENT_CHOICE_PENDING"]);
    });

    await check("deferred confirmation rejects wrong intent, another owner and wrong role without writes", async () => {
      assert.equal((await call(otherUser, confirmPath(request._id), { method: "POST" })).status, 404);
      assert.equal((await call(advisorUser, confirmPath(request._id), { method: "POST" })).status, 403);
      assert.equal((await call(ownerUser, confirmPath("bad"), { method: "POST" })).status, 400);
      assert.equal((await call(otherUser, confirmPath(pendingPayNowRequest._id), { method: "POST" })).status, 409);
      assert.equal(await FinancialRecord.countDocuments({ extraHoursRequest: request._id }), 0);
      assert.equal((await ExtraHoursRequest.findById(request._id)).settlementStatus, "AWAITING_PAYMENT_CHOICE");
      assert.equal(await Notification.countDocuments({ relatedEntity: { entityType: "ExtraHoursRequest", entityId: request._id },
        type: "EXTRA_HOURS_DEFERRED" }), 0);
    });

    await check("confirmation records an unassigned charge and the next created installment receives it", async () => {
      const selected = await call(otherUser, choosePath(noInstallmentRequest._id), {
        method: "PATCH", body: JSON.stringify({ settlementIntent: "NEXT_INSTALLMENT" }),
      });
      assert.equal(selected.status, 200);
      assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_SETTLEMENT_CHOSEN", "relatedEntity.entityId": noInstallmentRequest._id }), 0);

      const confirmed = await call(otherUser, confirmPath(noInstallmentRequest._id), { method: "POST" });
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      assert.equal(confirmed.data.deferredCharge.pendingInstallmentAssignment, true);
      assert.equal(confirmed.data.deferredCharge.installment, null);
      assert.equal(confirmed.data.deferredCharge.amount, 1600);
      assert.equal(await Installment.countDocuments({ student: other._id }), 0);

      const [saved, charge, receipt] = await Promise.all([
        ExtraHoursRequest.findById(noInstallmentRequest._id).lean(),
        FinancialRecord.findOne({ extraHoursRequest: noInstallmentRequest._id, recordType: "DEFERRED_CHARGE" }).lean(),
        call(otherUser, `/api/advising-students/me/extra-hours-requests/${noInstallmentRequest._id}/receipt`),
      ]);
      assert.equal(saved.settlementStatus, "DEFERRED_TO_NEXT_INSTALLMENT");
      assert.equal(saved.deferredCharge.status, "OUTSTANDING");
      assert.equal(saved.deferredCharge.installmentReference, undefined);
      assert.equal(charge.status, "OUTSTANDING");
      assert.equal(charge.deferredChargeReference, undefined);
      assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_DEFERRED", "relatedEntity.entityId": noInstallmentRequest._id }), 1);
      assert.deepEqual(availableFinancialActions(charge, saved), ["CANCEL_DEFERRED"]);
      const pendingGrant = activatedExtraHoursByCourse([saved], { hours: 20, probation: false, bachelorProject: false });
      assert.equal(pendingGrant.get(String(course._id))[0].hours, 2);
      assert.equal(receipt.status, 200);
      assert.equal(receipt.data.receipt.pendingInstallmentAssignment, true);
      assert.equal(receipt.data.receipt.installment, null);
      const pendingReceiptPdf = await renderExtraHoursReceiptPdf(receipt.data.receipt);
      assert.equal(pendingReceiptPdf.subarray(0, 4).toString(), "%PDF");

      const upcoming = await create(Installment, {
        student: other._id,
        academicTerm: term._id,
        reference: "INST-930-CREATED-LATER",
        dueDate: new Date(now.getTime() + 30 * 86400000),
        baseAmount: 8000,
      });
      const [linked, linkedCharge, linkedRequest, linkedReceipt] = await Promise.all([
        Installment.findById(upcoming._id).lean(),
        FinancialRecord.findById(charge._id).lean(),
        ExtraHoursRequest.findById(noInstallmentRequest._id).lean(),
        call(otherUser, `/api/advising-students/me/extra-hours-requests/${noInstallmentRequest._id}/receipt`),
      ]);
      assert.equal(linked.deferredCharges.length, 1);
      assert.equal(linked.deferredCharges[0].amount, 1600);
      assert.equal(linked.deferredChargeTotal, 1600);
      assert.equal(linked.totalAmount, 9600);
      assert.equal(linkedCharge.deferredChargeReference, upcoming.reference);
      assert.equal(linkedRequest.deferredCharge.installmentReference, upcoming.reference);
      assert.equal(linkedReceipt.status, 200);
      assert.equal(linkedReceipt.data.receipt.installment.reference, upcoming.reference);
      assert.equal((await call(otherUser, confirmPath(noInstallmentRequest._id), { method: "POST" })).status, 409);
    });

    await check("student confirms one outstanding charge on the nearest installment and activates the approved grant", async () => {
      const selected = await call(ownerUser, choosePath(request._id), {
        method: "PATCH", body: JSON.stringify({ settlementIntent: "NEXT_INSTALLMENT" }),
      });
      assert.equal(selected.status, 200);
      assert.equal(selected.data.request.settlementStatus, "AWAITING_PAYMENT_CHOICE");
      assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_SETTLEMENT_CHOSEN", "relatedEntity.entityId": request._id }), 1);
      const response = await call(ownerUser, confirmPath(request._id), { method: "POST" });
      assert.equal(response.status, 200);
      assert.equal(response.data.deferredCharge.installment.reference, earliestInstallment.reference);
      assert.equal(response.data.deferredCharge.amount, 1600);
      const [saved, financialRecords, installment] = await Promise.all([
        ExtraHoursRequest.findById(request._id).lean(),
        FinancialRecord.find({ extraHoursRequest: request._id }).lean(),
        Installment.findById(earliestInstallment._id).lean(),
      ]);
      assert.equal(saved.settlementStatus, "DEFERRED_TO_NEXT_INSTALLMENT");
      assert.equal(saved.settlementOption, "DEFERRED");
      assert.equal(saved.deferredCharge.status, "OUTSTANDING");
      assert.equal(installment.deferredCharges.length, 1);
      assert.equal(installment.deferredChargeTotal, 1600);
      assert.equal(installment.totalAmount, 8600);
      assert.equal(financialRecords.length, 1);
      assert.equal(financialRecords[0].recordType, "DEFERRED_CHARGE");
      assert.equal(financialRecords[0].status, "OUTSTANDING");
      assert.equal(financialRecords[0].settlementOption, "DEFERRED");
      assert.equal((await WalletTransaction.countDocuments({ student: owner._id })).valueOf(), 0);
      const grants = activatedExtraHoursByCourse([saved], { hours: 20, probation: false, bachelorProject: false });
      assert.equal(grants.get(String(course._id))[0].hours, 2);
      const history = await call(ownerUser, "/api/advising-students/me/extra-hours-requests/history");
      const entry = history.data.requests.find((item) => item.requestId === String(request._id));
      assert.equal(entry.settlement.status, "DEFERRED_TO_NEXT_INSTALLMENT");
      assert.equal(entry.receiptType, "DEFERRED_PAYMENT_CONFIRMATION");
      assert.deepEqual(await findProcessingBlockers(owner, term), []);
      const paymentHistory = await call(ownerUser, "/api/advising-students/me/payment-history");
      assert.equal(paymentHistory.status, 200);
      const deferredHistory = paymentHistory.data.deferredCharges.find((charge) => charge.relatedRequest?.id === String(request._id));
      assert.equal(deferredHistory.status, "OUTSTANDING");
      assert.equal(deferredHistory.reference, earliestInstallment.reference);
      const receipt = await call(ownerUser, `/api/advising-students/me/extra-hours-requests/${request._id}/receipt`);
      assert.equal(receipt.data.receipt.documentType, "DEFERRED_PAYMENT_CONFIRMATION");
      assert.equal(receipt.data.receipt.installment.reference, earliestInstallment.reference);
      assert.equal(receipt.data.receipt.amountDue, 1600);
      assert.equal((await call(ownerUser, confirmPath(request._id), { method: "POST" })).status, 409);
      assert.equal((await call(ownerUser, `/api/advising-students/me/extra-hours-requests/${request._id}/payment`, {
        method: "POST", body: JSON.stringify({ method: "WALLET" }),
      })).status, 409);
      assert.equal(await FinancialRecord.countDocuments({ extraHoursRequest: request._id }), 1);
      assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_DEFERRED", "relatedEntity.entityId": request._id }), 1);
    });

    await check("concurrent deferred confirmations settle once and keep the installment total consistent", async () => {
      const raceRequest = await makeRequest(owner, {
        decisionStatus: "APPROVED", decidedBy: coordinatorUser._id, decidedAt: now,
        decisionNote: "Approved for concurrent confirmation test.", settlementStatus: "AWAITING_PAYMENT_CHOICE",
        settlementIntent: "NEXT_INSTALLMENT",
      });
      const attempts = await Promise.all([
        call(ownerUser, confirmPath(raceRequest._id), { method: "POST" }),
        call(ownerUser, confirmPath(raceRequest._id), { method: "POST" }),
      ]);
      assert.deepEqual(attempts.map((attempt) => attempt.status).sort(), [200, 409]);
      assert.equal(await FinancialRecord.countDocuments({ extraHoursRequest: raceRequest._id, recordType: "DEFERRED_CHARGE" }), 1);
      const installment = await Installment.findById(earliestInstallment._id).lean();
      assert.equal(installment.deferredCharges.filter((charge) => String(charge.extraHoursRequest) === String(raceRequest._id)).length, 1);
      assert.equal(installment.deferredChargeTotal, 3200);
      assert.equal(installment.totalAmount, 10200);
    });

    await check("wallet payment remains a separate PAY_NOW path and debits once", async () => {
      const payRequest = await makeRequest(owner, {
        decisionStatus: "APPROVED", decidedBy: coordinatorUser._id, decidedAt: now,
        decisionNote: "Approved for wallet payment.", settlementStatus: "AWAITING_PAYMENT_CHOICE", settlementIntent: "PAY_NOW",
      });
      const payment = await call(ownerUser, `/api/advising-students/me/extra-hours-requests/${payRequest._id}/payment`, {
        method: "POST", body: JSON.stringify({ method: "WALLET" }),
      });
      assert.equal(payment.status, 200);
      assert.equal(payment.data.payment.status, "PAID");
      assert.equal((await Student.findById(owner._id)).walletBalance, 3400);
      assert.equal(await FinancialRecord.countDocuments({ extraHoursRequest: payRequest._id, recordType: "CHARGE" }), 1);
      assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_PAID", "relatedEntity.entityId": payRequest._id }), 1);
      assert.equal(await Notification.countDocuments({ recipient: ownerUser._id,
        type: "EXTRA_HOURS_PAID", "relatedEntity.entityId": payRequest._id }), 0);
    });

    if (process.argv.includes("--ui")) {
      const uiRequest = await makeRequest(owner, {
        decisionStatus: "APPROVED", decidedBy: coordinatorUser._id, decidedAt: now,
        decisionNote: "Approved for next-installment confirmation.", settlementStatus: "AWAITING_PAYMENT_CHOICE",
      });
      const unassignedUiRequest = await makeRequest(uiOwner, {
        decisionStatus: "APPROVED", decidedBy: coordinatorUser._id, decidedAt: now,
        decisionNote: "Approved before the next installment was created.", settlementStatus: "AWAITING_PAYMENT_CHOICE",
      });
      const { runDeferredSettlementUi } = await import(pathToFileURL(
        path.resolve(__dirname, "../../../client/testSuiteDeferredSettlement.mjs")
      ));
      await runDeferredSettlementUi({ baseUrl, user: ownerUser, token: token(ownerUser), requestId: String(uiRequest._id), check });
      await runDeferredSettlementUi({ baseUrl, user: uiOwnerUser, token: token(uiOwnerUser),
        requestId: String(unassignedUiRequest._id), pendingInstallmentAssignment: true, check });
    }

    console.log(`${passed} Req93 deferred-settlement checks passed.`);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState) await mongoose.disconnect();
    if (replica) await replica.stop();
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
    if (originalEnvironment === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalEnvironment;
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
