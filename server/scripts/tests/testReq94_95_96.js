// Requirements 94-96: node scripts/tests/testReq94_95_96.js
// Uses isolated controlled models by default; --integration uses an in-memory MongoDB replica set.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Installment = require("../../src/models/Installment");
const Notification = require("../../src/models/Notification");
const router = require("../../src/routes/advisingStudentRoutes");
const coordinatorRouter = require("../../src/routes/coordinatorRoutes");
const { installControlledModels } = require("./req69TestDatabase");

const create = (Model, input) => new Model(input).save();
const ids = {
  request: () => new mongoose.Types.ObjectId(),
};
let passed = 0;
const check = async (name, run) => { await run(); passed += 1; console.log(`PASS ${name}`); };

(async () => {
  let restore;
  let server;
  let replSet;
  const integration = process.argv.includes("--integration");
  const originalSecret = process.env.JWT_SECRET;
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.JWT_SECRET = randomUUID();
  process.env.NODE_ENV = "test";
  try {
    if (integration) {
      replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
      await mongoose.connect(replSet.getUri("req94_95_96"));
      await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
    } else restore = installControlledModels();
    let serial = 0;
    const makeUser = (role, name, accountStatus = "ACTIVE") => {
      const username = `r94-${++serial}`;
      return create(User, {
        username,
        fullName: name,
        email: `${username}${role === "STUDENT" ? "@student.guc.edu.eg" : "@guc.edu.eg"}`,
        passwordHash: "test-only-hash",
        role,
        accountStatus,
      });
    };
    const [ownerUser, otherUser, normalUser, advisorUser, secondAdvisorUser, coordinatorUser] = await Promise.all([
      makeUser("STUDENT", "History Owner"),
      makeUser("STUDENT", "Other Owner"),
      makeUser("STUDENT", "Normal Student"),
      makeUser("ADVISOR", "Requesting Advisor"),
      makeUser("ADVISOR", "Second Advisor"),
      makeUser("COORDINATOR", "Coordinator User"),
    ]);
    const makeStudent = (user, studentId, studentType = "ADVISING") => create(Student, {
      user: user._id,
      studentId,
      studentType,
      major: "CS",
      gpa: 2.1,
      currentSemester: 5,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      walletBalance: 5000,
    });
    const [owner, other, normal] = await Promise.all([
      makeStudent(ownerUser, "64-10001"),
      makeStudent(otherUser, "64-10002"),
      makeStudent(normalUser, "64-10003", "NORMAL"),
    ]);
    const [advisor, secondAdvisor] = await Promise.all([
      create(Advisor, { user: advisorUser._id, advisingSystemStatus: "ACTIVE" }),
      create(Advisor, { user: secondAdvisorUser._id, advisingSystemStatus: "ACTIVE" }),
    ]);
    const term = await create(AcademicTerm, {
      academicYear: "2026/2027", season: "WINTER",
      termStartDate: "2026-09-01", termEndDate: "2027-02-01",
      teachingStartDate: "2026-09-15", teachingEndDate: "2027-01-15",
      registrationStartDate: "2026-08-01", registrationEndDate: "2026-08-31",
      advisingDeadline: "2026-08-31", wholeScheduleSwapDeadline: "2027-01-31",
    });
    const course = await create(Course, {
      code: "CSEN 901", name: "Request History Test Course", creditHours: 2,
      courseType: "CORE", majors: ["CS"], lectureHours: 2,
    });

    const makeRequest = (student, overrides = {}, requester = advisor) => create(ExtraHoursRequest, {
      student: student._id,
      requestingAdvisor: requester._id,
      academicTerm: term._id,
      requestedItems: [{ course: course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2,
      standardCreditHourAllowance: 20,
      totalAllowedCreditHours: 22,
      totalCost: 1600,
      eligibilitySnapshot: {
        academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false,
        graduatingWithinOneYear: false, currentCreditHours: 20, resultingCreditHours: 22,
        maximumCreditHours: 34, eligible: true, reasons: [],
      },
      submittedAt: new Date("2026-10-01T08:00:00Z"),
      ...overrides,
    });
    const makeRecord = (request, values) => create(FinancialRecord, {
      student: request.student,
      extraHoursRequest: request._id,
      amount: 1600,
      relevantDate: new Date("2026-10-04T08:00:00Z"),
      ...values,
    });
    const pending = await makeRequest(owner);
    const otherAdvisorPending = await makeRequest(owner, {}, secondAdvisor);
    const decision = { decidedBy: coordinatorUser._id, decidedAt: new Date("2026-10-02T09:00:00Z"), decisionNote: "Reviewed by the Coordinator." };
    const awaiting = await makeRequest(owner, { decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE", ...decision });
    const paid = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "PAID", settlementOption: "WALLET",
      paymentAttempts: [{ method: "WALLET", status: "SUCCESS", transactionReference: "WALLET-TX-9401", attemptedAt: new Date("2026-10-03T10:00:00Z") }],
      ...decision,
    });
    await makeRecord(paid, { recordType: "CHARGE", settlementOption: "WALLET", status: "PAID", transactionReference: "WALLET-TX-9401" });
    const deferred = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT", settlementOption: "DEFERRED",
      deferredCharge: { installmentReference: "INST-R94-1", amount: 1600, confirmedAt: new Date("2026-10-04T12:00:00Z"), status: "OUTSTANDING" },
      ...decision,
    });
    const deferredRecord = await makeRecord(deferred, {
      recordType: "DEFERRED_CHARGE", settlementOption: "DEFERRED", status: "OUTSTANDING", deferredChargeReference: "INST-R94-1",
    });
    const deferredCancelled = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "CANCELLED", settlementOption: "DEFERRED",
      deferredCharge: { installmentReference: "INST-R94-CANCEL", amount: 1600, confirmedAt: new Date("2026-10-04T13:00:00Z"), status: "REMOVED" },
      ...decision,
    });
    const cancelledDeferredRecord = await makeRecord(deferredCancelled, {
      recordType: "DEFERRED_CHARGE", settlementOption: "DEFERRED", status: "CANCELLED", deferredChargeReference: "INST-R94-CANCEL",
    });
    await makeRecord(deferredCancelled, {
      recordType: "REVERSAL", settlementOption: "DEFERRED", status: "CANCELLED", transactionReference: "CANCEL-R94-DEFERRED",
      deferredChargeReference: "INST-R94-CANCEL", reversedFrom: cancelledDeferredRecord._id, reversalReason: "Coordinator cancelled the extra-hours charge.",
    });
    const inconsistentDeferred = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT", settlementOption: "DEFERRED",
      deferredCharge: { installmentReference: "INST-R94-BAD", amount: 1600, confirmedAt: new Date("2026-10-04T13:00:00Z"), status: "OUTSTANDING" },
      ...decision,
    });
    await makeRecord(inconsistentDeferred, {
      amount: 1500, recordType: "DEFERRED_CHARGE", settlementOption: "DEFERRED", status: "OUTSTANDING", deferredChargeReference: "INST-R94-BAD",
    });
    const orphanDeferred = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT", settlementOption: "DEFERRED",
      deferredCharge: { installmentReference: "INST-R94-ORPHAN", amount: 1600, confirmedAt: new Date("2026-10-04T14:00:00Z"), status: "OUTSTANDING" },
      ...decision,
    });
    await makeRecord(orphanDeferred, {
      recordType: "DEFERRED_CHARGE", settlementOption: "DEFERRED", status: "OUTSTANDING", deferredChargeReference: "INST-R94-ORPHAN",
    });
    await create(Installment, {
      student: owner._id,
      academicTerm: term._id,
      reference: "INST-R94-1",
      dueDate: new Date("2026-11-01T00:00:00Z"),
      baseAmount: 7000,
      deferredCharges: [{ financialRecord: deferredRecord._id, extraHoursRequest: deferred._id, amount: 1600 }],
      deferredChargeTotal: 1600,
      totalAmount: 8600,
    });
    const failed = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "FAILED", settlementOption: "GATEWAY",
      settlementIntent: "PAY_NOW",
      paymentAttempts: [{ method: "GATEWAY", status: "FAILED", transactionReference: "GATEWAY-FAIL-9401", attemptedAt: new Date("2026-10-05T12:00:00Z") }],
      ...decision,
    });
    const cancelled = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "CANCELLED", settlementOption: "GATEWAY",
      settlementIntent: "PAY_NOW",
      paymentAttempts: [{ method: "GATEWAY", status: "CANCELLED", transactionReference: "GATEWAY-CANCEL-9401", attemptedAt: new Date("2026-10-06T12:00:00Z") }],
      ...decision,
    });
    const refunded = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "REFUNDED", settlementOption: "WALLET",
      paymentAttempts: [{ method: "WALLET", status: "SUCCESS", transactionReference: "WALLET-TX-9402", attemptedAt: new Date("2026-10-07T12:00:00Z") }],
      ...decision,
    });
    const refundedCharge = await makeRecord(refunded, { recordType: "CHARGE", settlementOption: "WALLET", status: "REFUNDED", transactionReference: "WALLET-TX-9402" });
    await makeRecord(refunded, { recordType: "REFUND", settlementOption: "WALLET", status: "REFUNDED", transactionReference: "REFUND-9402", reversedFrom: refundedCharge._id });
    const rejected = await makeRequest(owner, { decisionStatus: "REJECTED", settlementStatus: "NONE", ...decision, decisionNote: "Coordinator rejected this request." });
    const legacyAdvisorDecision = await makeRequest(owner, {
      decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE",
      decidedBy: advisorUser._id, decidedAt: new Date("2026-10-08T12:00:00Z"), decisionNote: "Legacy Advisor decision.",
    });
    const otherStudentsRequest = await makeRequest(other, {
      decisionStatus: "APPROVED", settlementStatus: "PAID", settlementOption: "GATEWAY",
      paymentAttempts: [{ method: "GATEWAY", status: "SUCCESS", transactionReference: "OTHER-TX", attemptedAt: new Date() }],
    });
    await makeRecord(otherStudentsRequest, { recordType: "CHARGE", settlementOption: "GATEWAY", status: "PAID", transactionReference: "OTHER-TX" });

    const app = express();
    app.use(express.json());
    app.use("/api/advising-students", router);
    app.use("/api/coordinator", coordinatorRouter);
    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET);
    const call = async (user, path, options = {}) => {
      const response = await fetch(`${baseUrl}/api/advising-students${path}`, {
        ...options,
        headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${token(user)}` } : {}), ...options.headers },
      });
      const contentType = response.headers.get("content-type") || "";
      return {
        status: response.status,
        headers: response.headers,
        data: contentType.includes("application/json") ? await response.json() : Buffer.from(await response.arrayBuffer()),
      };
    };

    await check("student history returns the Coordinator decision and every required settlement status", async () => {
      const response = await call(ownerUser, "/me/extra-hours-requests/history");
      assert.equal(response.status, 200);
      assert.equal(response.data.count, 13);
      const byId = new Map(response.data.requests.map((request) => [request.requestId, request]));
      assert.equal(byId.get(String(awaiting._id)).decision.status, "APPROVED");
      assert.equal(byId.get(String(awaiting._id)).decision.coordinator, "Coordinator User");
      assert.equal(byId.get(String(awaiting._id)).settlement.label, "Awaiting Payment Choice");
      assert.deepEqual(new Set(response.data.requests.map((request) => request.settlement.label)), new Set([
        "Awaiting Coordinator Decision", "Awaiting Payment Choice", "Paid", "Deferred to Next Installment", "Failed", "Cancelled", "Refunded", "No settlement recorded",
      ]));
      assert.equal(byId.get(String(pending._id)).canWithdraw, false);
      assert.equal(byId.get(String(paid._id)).receiptType, "PAYMENT_RECEIPT");
      assert.equal(byId.get(String(deferred._id)).receiptType, "DEFERRED_PAYMENT_CONFIRMATION");
      assert.equal(byId.get(String(inconsistentDeferred._id)).receiptType, null);
      assert.equal(byId.get(String(orphanDeferred._id)).receiptType, null);
      assert.ok(byId.get(String(failed._id)).statusHistory.some((entry) => entry.status === "FAILED"));
      assert.ok(byId.get(String(rejected._id)).statusHistory.some((entry) => entry.type === "COORDINATOR_DECISION" && entry.status === "REJECTED"));
      assert.ok(byId.get(String(refunded._id)).statusHistory.some((entry) => entry.type === "FINANCIAL_ADJUSTMENT" && entry.label === "Refund recorded"));
      assert.ok(byId.get(String(deferredCancelled._id)).statusHistory.some((entry) => entry.type === "FINANCIAL_ADJUSTMENT" && entry.label === "Deferred charge cancelled"));
      const legacyDecision = byId.get(String(legacyAdvisorDecision._id));
      assert.equal(legacyDecision.decision.actorRole, "ADVISOR");
      assert.equal(legacyDecision.decision.coordinator, null);
      assert.ok(legacyDecision.statusHistory.some((entry) => entry.type === "RECORDED_DECISION" && entry.label === "Advisor decision"));
      assert.equal((await call(ownerUser, "/me/extra-hours-requests/history?unexpected=true")).status, 400);
    });

    await check("Advisor and Coordinator can read one student's history while other roles cannot", async () => {
      const advisorResponse = await call(advisorUser, `/students/${owner.studentId}/extra-hours-requests`);
      assert.equal(advisorResponse.status, 200);
      assert.equal(advisorResponse.data.requests.find((request) => request.requestId === String(pending._id)).canWithdraw, true);
      assert.equal(advisorResponse.data.requests.find((request) => request.requestId === String(otherAdvisorPending._id)).canWithdraw, false);
      assert.equal((await call(coordinatorUser, `/students/${owner.studentId}/extra-hours-requests`)).status, 200);
      assert.equal((await call(normalUser, "/me/extra-hours-requests/history")).status, 403);
      assert.equal((await call(coordinatorUser, "/me/extra-hours-requests/history")).status, 403);
      assert.equal((await call(advisorUser, "/students/64-99999/extra-hours-requests")).status, 404);
    });

    await check("payment receipt includes method and transaction reference and downloads as PDF", async () => {
      const json = await call(ownerUser, `/me/extra-hours-requests/${paid._id}/receipt`);
      assert.equal(json.status, 200);
      assert.equal(json.data.receipt.documentType, "PAYMENT_RECEIPT");
      assert.equal(json.data.receipt.paymentMethod, "WALLET");
      assert.equal(json.data.receipt.transactionReference, "WALLET-TX-9401");
      const pdf = await call(ownerUser, `/me/extra-hours-requests/${paid._id}/receipt/pdf`);
      assert.equal(pdf.status, 200);
      assert.match(pdf.headers.get("content-type"), /application\/pdf/);
      assert.match(pdf.headers.get("content-disposition"), /payment-receipt-/);
      assert.equal(pdf.data.subarray(0, 4).toString(), "%PDF");
    });

    await check("deferred document shows its installment and due amount and is never a paid receipt", async () => {
      const json = await call(ownerUser, `/me/extra-hours-requests/${deferred._id}/receipt`);
      assert.equal(json.status, 200);
      assert.equal(json.data.receipt.documentType, "DEFERRED_PAYMENT_CONFIRMATION");
      assert.equal(json.data.receipt.title, "Deferred-Payment Confirmation");
      assert.equal(json.data.receipt.installment.reference, "INST-R94-1");
      assert.equal(json.data.receipt.amountDue, 1600);
      assert.equal(new Date(json.data.receipt.confirmedAt).toISOString(), "2026-10-04T12:00:00.000Z");
      assert.notEqual(json.data.receipt.documentType, "PAYMENT_RECEIPT");
      const pdf = await call(ownerUser, `/me/extra-hours-requests/${deferred._id}/receipt/pdf`);
      assert.equal(pdf.status, 200);
      assert.match(pdf.headers.get("content-disposition"), /deferred-payment-confirmation-/);
      assert.equal(pdf.data.subarray(0, 4).toString(), "%PDF");
    });

    await check("receipt lookup blocks other students, staff, invalid IDs and unsettled requests", async () => {
      assert.equal((await call(ownerUser, `/me/extra-hours-requests/${otherStudentsRequest._id}/receipt`)).status, 404);
      assert.equal((await call(advisorUser, `/me/extra-hours-requests/${paid._id}/receipt`)).status, 403);
      assert.equal((await call(ownerUser, "/me/extra-hours-requests/bad/receipt")).status, 400);
      assert.equal((await call(ownerUser, `/me/extra-hours-requests/${awaiting._id}/receipt`)).status, 409);
      assert.equal((await call(ownerUser, `/me/extra-hours-requests/${inconsistentDeferred._id}/receipt`)).status, 409);
      assert.equal((await call(ownerUser, `/me/extra-hours-requests/${orphanDeferred._id}/receipt`)).status, 409);
    });

    await check("failed and cancelled gateway retries update Req94, receipt and Req96 history together", async () => {
      const attemptPath = (requestId) => `/me/extra-hours-requests/${requestId}/gateway-sandbox-attempts`;
      const initialList = await call(ownerUser, "/me/extra-hours-requests");
      assert.equal(initialList.status, 200);
      const retryIds = new Set(initialList.data.requests.map((request) => request.requestId));
      assert.ok(retryIds.has(String(failed._id)));
      assert.ok(retryIds.has(String(cancelled._id)));

      const originalFailedReference = failed.paymentAttempts[0].transactionReference;
      assert.equal((await call(otherUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalFailedReference }),
      })).status, 404);
      assert.equal((await call(advisorUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalFailedReference }),
      })).status, 403);
      assert.equal((await call(normalUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalFailedReference }),
      })).status, 403);
      assert.equal((await call(ownerUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: "stale-reference" }),
      })).status, 409);
      assert.equal((await call(ownerUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalFailedReference, cardNumber: "4111111111111111" }),
      })).status, 400);

      const failedRetry = await call(ownerUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "FAILED", previousAttemptReference: originalFailedReference }),
      });
      assert.equal(failedRetry.status, 200);
      assert.equal(failedRetry.data.payment.status, "FAILED");
      assert.notEqual(failedRetry.data.payment.transactionReference, originalFailedReference);
      const failedHistory = await call(ownerUser, "/me/extra-hours-requests/history");
      const failedRow = failedHistory.data.requests.find((request) => request.requestId === String(failed._id));
      assert.deepEqual(failedRow.statusHistory.filter((event) => event.type === "PAYMENT_ATTEMPT").map((event) => event.status), ["FAILED", "FAILED"]);
      assert.equal((await FinancialRecord.find({ extraHoursRequest: failed._id }).lean()).length, 0);
      if (integration) assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_GATEWAY_FAILED", "relatedEntity.entityId": failed._id }), 1);

      const staleAfterRetry = await call(ownerUser, attemptPath(failed._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalFailedReference }),
      });
      assert.equal(staleAfterRetry.status, 409);

      const originalCancelledReference = cancelled.paymentAttempts[0].transactionReference;
      const successfulRetry = await call(ownerUser, attemptPath(cancelled._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalCancelledReference }),
      });
      assert.equal(successfulRetry.status, 200);
      assert.equal(successfulRetry.data.payment.status, "PAID");
      const saved = await ExtraHoursRequest.findById(cancelled._id).lean();
      assert.equal(saved.settlementStatus, "PAID");
      assert.deepEqual(saved.paymentAttempts.map((attempt) => attempt.status), ["CANCELLED", "SUCCESS"]);
      const charges = await FinancialRecord.find({ extraHoursRequest: cancelled._id, recordType: "CHARGE" }).lean();
      assert.equal(charges.length, 1);
      assert.equal(charges[0].transactionReference, successfulRetry.data.payment.transactionReference);
      if (integration) assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_GATEWAY_PAID", "relatedEntity.entityId": cancelled._id }), 1);
      const paymentHistory = await call(ownerUser, "/me/payment-history");
      assert.equal(paymentHistory.status, 200);
      const paidHistoryRecord = paymentHistory.data.payments.find((record) => record.relatedRequest?.id === String(cancelled._id));
      assert.equal(paidHistoryRecord?.settlementOption, "GATEWAY");
      assert.equal(paidHistoryRecord?.status, "PAID");

      const history = await call(ownerUser, "/me/extra-hours-requests/history");
      const row = history.data.requests.find((request) => request.requestId === String(cancelled._id));
      assert.equal(row.settlement.status, "PAID");
      assert.deepEqual(row.statusHistory.filter((event) => event.type === "PAYMENT_ATTEMPT").map((event) => event.status), ["CANCELLED", "SUCCESS"]);
      assert.equal(row.receiptType, "PAYMENT_RECEIPT");
      const receipt = await call(ownerUser, `/me/extra-hours-requests/${cancelled._id}/receipt`);
      assert.equal(receipt.status, 200);
      assert.equal(receipt.data.receipt.paymentMethod, "GATEWAY");
      assert.equal(receipt.data.receipt.transactionReference, successfulRetry.data.payment.transactionReference);
      assert.equal((await call(ownerUser, attemptPath(cancelled._id), {
        method: "POST", body: JSON.stringify({ outcome: "SUCCESS", previousAttemptReference: originalCancelledReference }),
      })).status, 409);
      if (integration) assert.equal(await Notification.countDocuments({ recipient: advisorUser._id,
        type: "EXTRA_HOURS_GATEWAY_PAID", "relatedEntity.entityId": cancelled._id }), 1);
    });

    await check("Advisor withdrawal is allowed only for its own pending request and is recorded", async () => {
      const path = (requestId) => `/students/${owner.studentId}/extra-hours-requests/${requestId}/withdraw`;
      const withdrawn = await call(advisorUser, path(pending._id), { method: "POST" });
      assert.equal(withdrawn.status, 200);
      assert.equal(withdrawn.data.request.requestStatus, "WITHDRAWN");
      const stored = await ExtraHoursRequest.findById(pending._id).lean();
      assert.equal(stored.requestStatus, "WITHDRAWN");
      assert.ok(stored.withdrawnAt);
      const history = await call(advisorUser, `/students/${owner.studentId}/extra-hours-requests`);
      const updated = history.data.requests.find((request) => request.requestId === String(pending._id));
      assert.equal(updated.requestStatusLabel, "Withdrawn");
      assert.equal(updated.decision.label, "Withdrawn before Coordinator decision");
      assert.equal(updated.settlement.label, "No settlement recorded");
      assert.ok(updated.statusHistory.some((event) => event.type === "WITHDRAWN"));
      assert.equal((await call(advisorUser, path(otherAdvisorPending._id), { method: "POST" })).status, 404);
      assert.equal((await call(coordinatorUser, path(String(awaiting._id)), { method: "POST" })).status, 403);
      assert.equal((await call(advisorUser, path(String(failed._id)), { method: "POST", body: JSON.stringify({ decisionStatus: "APPROVED" }) })).status, 400);
    });

    await check("approved, rejected, paid, deferred and repeated withdrawals are rejected", async () => {
      const path = (requestId) => `/students/${owner.studentId}/extra-hours-requests/${requestId}/withdraw`;
      for (const request of [awaiting, paid, deferred, rejected, failed, cancelled, refunded, pending]) {
        assert.equal((await call(advisorUser, path(String(request._id)), { method: "POST" })).status, 409, `${request.settlementStatus}/${request.decisionStatus}`);
      }
      const malformed = await call(advisorUser, path("bad"), { method: "POST" });
      assert.equal(malformed.status, 400);
    });

    await check("inactive and unregistered Advisors cannot read or withdraw requests", async () => {
      const inactiveUser = await makeUser("ADVISOR", "Inactive Advisor", "INACTIVE");
      const inactiveProfileUser = await makeUser("ADVISOR", "Removed Advisor");
      await create(Advisor, { user: inactiveProfileUser._id, advisingSystemStatus: "REMOVED" });
      const noProfileUser = await makeUser("ADVISOR", "Unregistered Advisor");
      assert.equal((await call(inactiveUser, `/students/${owner.studentId}/extra-hours-requests`)).status, 403);
      assert.equal((await call(inactiveProfileUser, `/students/${owner.studentId}/extra-hours-requests`)).status, 403);
      assert.equal((await call(noProfileUser, `/students/${owner.studentId}/extra-hours-requests`)).status, 403);
    });

    if (process.argv.includes("--ui")) {
      const { runExtraHoursGatewayRetryUi } = await import(pathToFileURL(path.resolve(
        __dirname, "../../../client/testSuiteExtraHoursGatewayRetry.mjs"
      )).href);
      await runExtraHoursGatewayRetryUi({
        baseUrl,
        user: ownerUser,
        token: token(ownerUser),
        requestId: String(failed._id),
        check,
      });
    }

    if (integration) await check("withdrawal and Coordinator approval race to one final state", async () => {
      const raceRequest = await makeRequest(owner, {
        eligibilitySnapshot: {
          academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false,
          graduatingWithinOneYear: true, currentCreditHours: 20, resultingCreditHours: 22,
          maximumCreditHours: 34, eligible: true, reasons: [],
        },
      });
      const [withdrawal, coordinatorDecision] = await Promise.all([
        call(advisorUser, `/students/${owner.studentId}/extra-hours-requests/${raceRequest._id}/withdraw`, { method: "POST" }),
        fetch(`${baseUrl}/api/coordinator/extra-hours-requests/${raceRequest._id}/decision`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token(coordinatorUser)}`, "Content-Type": "application/json" },
          body: JSON.stringify({ status: "APPROVED", responseNote: "Race test decision." }),
        }).then(async (response) => ({ status: response.status, data: await response.json() })),
      ]);
      assert.ok([200, 409].includes(withdrawal.status));
      assert.ok([200, 409].includes(coordinatorDecision.status));
      assert.notEqual(withdrawal.status === 200, coordinatorDecision.status === 200);
      const saved = await ExtraHoursRequest.findById(raceRequest._id).lean();
      if (withdrawal.status === 200) {
        assert.equal(saved.requestStatus, "WITHDRAWN");
        assert.equal(saved.decisionStatus, "PENDING");
        assert.equal(saved.settlementStatus, "NONE");
      } else {
        assert.equal(saved.requestStatus, "OPEN");
        assert.equal(saved.decisionStatus, "APPROVED");
        assert.equal(saved.settlementStatus, "AWAITING_PAYMENT_CHOICE");
      }
    });

    console.log(`${passed} Requirement 94-96 checks passed (${integration ? "in-memory MongoDB" : "isolated controlled models"}).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (restore) restore();
    if (integration) {
      if (mongoose.connection.readyState) await mongoose.disconnect();
      if (replSet) await replSet.stop();
    }
    process.env.JWT_SECRET = originalSecret;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
