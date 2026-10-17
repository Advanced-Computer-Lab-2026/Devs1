// Run from server: node scripts/seeds/seedPaymentHistory.js [--student-id=61-10001]
// Adds demo history only. Does not process payments, debit wallets, or alter schedules.
const path = require("node:path");
const { createHash } = require("node:crypto");
const mongoose = require("mongoose");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const Advisor = require("../../src/models/Advisor");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");

const PAYMENT_STATUSES = ["PENDING", "PAID", "OUTSTANDING", "FAILED", "CANCELLED", "REFUNDED", "REVERSED"];
const DEFERRED_STATUSES = ["OUTSTANDING", "REMOVED", "SETTLED"];
const PREFIX = "PAYMENT-HISTORY-DEMO-V1";
const demoId = (studentId, key) => new mongoose.Types.ObjectId(
  createHash("sha256").update(`${PREFIX}:${studentId}:${key}`).digest("hex").slice(0, 24)
);

const seedPaymentHistory = async ({ studentId = "61-10001" } = {}) => {
  if (!/^\d{2}-\d{5}$/.test(studentId)) throw new Error("Student IDs must use the XX-XXXXX format.");
  const student = await Student.findOne({ studentId }).lean();
  if (!student || student.studentType !== "ADVISING") {
    throw new Error(`An existing advising student ${studentId} is required. Run the student/advising seeds first, or use --student-id=XX-XXXXX.`);
  }
  const user = await User.findById(student.user).lean();
  if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") {
    throw new Error("The advising student must have an active Student login.");
  }
  const advisors = await Advisor.find({ advisingSystemStatus: "ACTIVE" })
    .populate("user", "role accountStatus").sort({ _id: 1 }).lean();
  const advisor = advisors.find((item) => item.user?.role === "ADVISOR" && item.user.accountStatus === "ACTIVE");
  // Historical terms keep demo requests out of the current advising workflow.
  const term = await AcademicTerm.findOne({ termEndDate: { $lt: new Date() } })
    .sort({ termEndDate: -1, _id: -1 }).lean();
  const course = await Course.findOne({ majors: student.major, creditHours: { $gte: 2 } })
    .sort({ code: 1 }).lean();
  if (!advisor) throw new Error("An active Advisor profile and login are required. Run the existing account/advising seeds first.");
  if (!term) throw new Error("A completed academic term is required. Run seedAcademicTerms.js first.");
  if (!course) throw new Error(`A course for ${student.major} with at least two credit hours is required. Run seedCourses.js first.`);

  const requests = [];
  const records = [];
  const dateAt = (index) => new Date(new Date(term.termEndDate).getTime() - (20 - index) * 86400000);
  const requestFor = (key, index, fields) => {
    const date = dateAt(index);
    const request = {
      _id: demoId(studentId, `request:${key}`), student: student._id,
      requestingAdvisor: advisor._id, academicTerm: term._id,
      requestedItems: [{ course: course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2, totalCost: 1600, standardCreditHourAllowance: 20, totalAllowedCreditHours: 22,
      eligibilitySnapshot: { academicStanding: "GOOD_ACADEMIC_STANDING", probationStudent: false,
        graduatingWithinOneYear: false, currentCreditHours: 20, resultingCreditHours: 22,
        maximumCreditHours: 34, eligible: true, reasons: [] },
      requestStatus: "OPEN", decisionStatus: "APPROVED", decidedBy: advisor.user._id,
      decisionNote: `${PREFIX}:${key}`, submittedAt: new Date(date.getTime() - 86400000), decidedAt: date,
      createdAt: new Date(date.getTime() - 86400000), updatedAt: date,
      ...fields,
    };
    requests.push(request);
    return request;
  };
  for (const [methodIndex, method] of ["WALLET", "GATEWAY"].entries()) {
    for (const [statusIndex, status] of PAYMENT_STATUSES.entries()) {
      const index = methodIndex * PAYMENT_STATUSES.length + statusIndex;
      const key = `${method}:${status}`;
      const reference = `${PREFIX}:${studentId}:${key}`;
      const date = dateAt(index);
      const request = requestFor(key, index, {
        settlementOption: method,
        settlementStatus: ({ PAID: "PAID", FAILED: "FAILED", CANCELLED: "CANCELLED", REFUNDED: "REFUNDED", REVERSED: "CANCELLED" })[status] || "AWAITING_PAYMENT_CHOICE",
        settlementIntent: "PAY_NOW",
        paymentAttempts: [{ method, status: ({ PAID: "SUCCESS", REFUNDED: "SUCCESS", REVERSED: "SUCCESS", CANCELLED: "CANCELLED", FAILED: "FAILED" })[status] || "PENDING",
          transactionReference: reference, attemptedAt: date }],
      });
      records.push({ _id: demoId(studentId, `record:${key}`), student: student._id,
        extraHoursRequest: request._id, recordType: status === "REFUNDED" ? "REFUND" : status === "REVERSED" ? "REVERSAL" : "CHARGE",
        amount: 1600, settlementOption: method, status, transactionReference: reference,
        relevantDate: date, createdBy: advisor.user._id, createdAt: date, updatedAt: date });
    }
  }
  for (const [index, status] of DEFERRED_STATUSES.entries()) {
    const key = `DEFERRED:${status}`;
    const reference = `${PREFIX}:${studentId}:${key}`;
    const request = requestFor(key, 14 + index, {
      settlementOption: "DEFERRED", settlementIntent: "NEXT_INSTALLMENT",
      settlementStatus: status === "REMOVED" ? "CANCELLED" : "DEFERRED_TO_NEXT_INSTALLMENT",
      deferredCharge: { installmentReference: reference, amount: 1600, confirmedAt: dateAt(14 + index), status },
    });
    records.push({ _id: demoId(studentId, `record:${key}`), student: student._id,
      extraHoursRequest: request._id, recordType: "DEFERRED_CHARGE", amount: 1600,
      settlementOption: "DEFERRED", status: ({ OUTSTANDING: "OUTSTANDING", REMOVED: "CANCELLED", SETTLED: "PAID" })[status],
      deferredChargeReference: reference, relevantDate: dateAt(14 + index), createdBy: advisor.user._id,
      createdAt: dateAt(14 + index), updatedAt: dateAt(14 + index) });
  }

  // Validate every fixture and collision before writing anything. Stable IDs and
  // insert-only upserts preserve demo lifecycle changes when this seed is rerun.
  for (const [Model, documents, marker] of [
    [ExtraHoursRequest, requests, "decisionNote"],
    [FinancialRecord, records, null],
  ]) {
    for (const document of documents) {
      await new Model(document).validate();
      const existing = await Model.findById(document._id).lean();
      if (existing && (String(existing.student) !== String(student._id) ||
          (marker ? existing[marker] !== document[marker]
            : (existing.transactionReference || existing.deferredChargeReference) !==
              (document.transactionReference || document.deferredChargeReference)))) {
        throw new Error(`Seed identifier collision in ${Model.modelName}; no records were written.`);
      }
    }
  }
  let insertedRequests = 0;
  let insertedRecords = 0;
  for (const document of requests) {
    const result = await ExtraHoursRequest.updateOne({ _id: document._id }, { $setOnInsert: document }, { upsert: true, runValidators: true, timestamps: false });
    insertedRequests += result.upsertedCount;
  }
  for (const document of records) {
    const result = await FinancialRecord.updateOne({ _id: document._id }, { $setOnInsert: document }, { upsert: true, runValidators: true, timestamps: false });
    insertedRecords += result.upsertedCount;
  }
  return { studentId, email: user.email, academicTerm: `${term.season} ${term.academicYear}`,
    paymentRows: 14, deferredChargeRows: 3, insertedRequests, insertedRecords };
};

if (require.main === module) {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
  (async () => {
    const args = process.argv.slice(2);
    if (args.length > 1 || args.some((arg) => !/^--student-id=\d{2}-\d{5}$/.test(arg))) {
      throw new Error("Usage: node scripts/seeds/seedPaymentHistory.js [--student-id=61-10001]");
    }
    if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in server/.env.");
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    const result = await seedPaymentHistory({ studentId: args[0]?.split("=")[1] || "61-10001" });
    console.log(`Payment history ready for ${result.studentId} (${result.email}), ${result.academicTerm}.`);
    console.log(`${result.paymentRows} demo payment rows; ${result.deferredChargeRows} demo deferred-charge rows.`);
    console.log(`Inserted ${result.insertedRequests} requests and ${result.insertedRecords} financial records; existing demo rows were preserved.`);
    console.log("Log in with that student's existing password, then open Home > Payments & Deferred Charges.");
  })().catch((error) => {
    console.error("Payment history seed failed:", error.message);
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}

module.exports = { seedPaymentHistory };
