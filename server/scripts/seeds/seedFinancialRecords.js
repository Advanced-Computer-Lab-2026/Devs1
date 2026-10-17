// Staff search/filter/detail fixtures. Reuses the existing insert-only history seed.
const path = require("node:path");
const mongoose = require("mongoose");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const Course = require("../../src/models/Course");
const FinancialRecord = require("../../src/models/FinancialRecord");
const { seedPaymentHistory } = require("./seedPaymentHistory");

const DEFAULT_STUDENTS = ["61-10001", "61-10003"];

const seedFinancialRecords = async ({ studentIds = DEFAULT_STUDENTS } = {}) => {
  if (!Array.isArray(studentIds) || studentIds.length < 1 || studentIds.length > 20 ||
      studentIds.some((id) => typeof id !== "string" || !/^\d{2}-\d{5}$/.test(id)) ||
      new Set(studentIds).size !== studentIds.length) {
    throw new Error("Supply 1–20 distinct student IDs in XX-XXXXX format.");
  }
  // Check every target before creating any fixture; never create or change accounts.
  for (const studentId of studentIds) {
    const student = await Student.findOne({ studentId }).lean();
    if (!student || student.studentType !== "ADVISING") throw new Error(`Existing advising student ${studentId} is required. Use --students=XX-XXXXX,XX-XXXXX to select other students.`);
    const user = await User.findById(student.user).lean();
    if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") throw new Error(`Student ${studentId} needs an active Student login.`);
    if (!await Course.exists({ majors: student.major, creditHours: { $gte: 2 } })) {
      throw new Error(`A course for student ${studentId}'s major with at least two credit hours is required.`);
    }
  }
  const summaries = [];
  for (const studentId of studentIds) summaries.push(await seedPaymentHistory({ studentId }));
  const examples = [];
  for (const studentId of studentIds) {
    const student = await Student.findOne({ studentId }).select("_id").lean();
    const rows = await FinancialRecord.find({ student: student._id, $or: [
      { transactionReference: new RegExp(`^PAYMENT-HISTORY-DEMO-V1:${studentId}:`) },
      { deferredChargeReference: new RegExp(`^PAYMENT-HISTORY-DEMO-V1:${studentId}:`) },
    ] }).sort({ relevantDate: -1, _id: -1 }).lean();
    const wallet = rows.find((row) => row.settlementOption === "WALLET" && row.status === "PAID");
    const deferred = rows.find((row) => row.settlementOption === "DEFERRED" && row.status === "OUTSTANDING");
    examples.push({ studentId, requestId: wallet ? String(wallet.extraHoursRequest) : null,
      transactionReference: wallet?.transactionReference || null,
      deferredChargeReference: deferred?.deferredChargeReference || null,
      dateFrom: rows.length ? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(rows[rows.length - 1].relevantDate) : null,
      dateTo: rows.length ? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(rows[0].relevantDate) : null });
  }
  return { summaries, examples, insertedRequests: summaries.reduce((sum, row) => sum + row.insertedRequests, 0),
    insertedRecords: summaries.reduce((sum, row) => sum + row.insertedRecords, 0) };
};

if (require.main === module) {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
  (async () => {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length && !args[0].startsWith("--students="))) {
      throw new Error("Usage: node scripts/seeds/seedFinancialRecords.js [--students=61-10001,61-10003]");
    }
    const studentIds = args.length ? args[0].slice("--students=".length).split(",") : DEFAULT_STUDENTS;
    if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in server/.env.");
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    const result = await seedFinancialRecords({ studentIds });
    console.log(`Inserted ${result.insertedRecords} financial records and ${result.insertedRequests} requests. Existing demo rows were preserved.`);
    console.log("Log in as Coordinator or Administrator, then open Home > Financial records.");
    console.log("Search and Cairo date-filter examples:");
    for (const example of result.examples) console.log(JSON.stringify(example, null, 2));
  })().catch((error) => { console.error("Financial-record seed failed:", error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
}

module.exports = { seedFinancialRecords };
