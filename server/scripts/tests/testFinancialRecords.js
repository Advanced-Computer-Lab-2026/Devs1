const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const WalletTransaction = require("../../src/models/WalletTransaction");
const Schedule = require("../../src/models/Schedule");
const router = require("../../src/routes/financialRecordRoutes");
const { startOfCairoDay } = require("../../src/services/financialRecordService");
const { validateFinancialRecordQuery } = require("../../src/validators/financialRecordValidator");

let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
const validate = (query) => {
  let status = 200;
  validateFinancialRecordQuery({ query }, { status(code) { status = code; return this; }, json() {} }, () => {});
  return status;
};

(async () => {
  await check("query validation: real calendar dates, ranges, enum values and pagination", async () => {
    assert.equal(validate({}), 200);
    assert.equal(validate({ dateFrom: "2024-02-29", dateTo: "2024-03-01", settlementOption: "WALLET", status: "PAID", page: "2" }), 200);
    for (const input of [{ dateFrom: "0000-01-01" }, { dateFrom: "2026-02-29" }, { dateTo: "2026-13-01" }, { dateFrom: "2026-10-02", dateTo: "2026-10-01" },
      { dateFrom: "2026-10-01T12:00:00Z" }, { settlementOption: "CASH" }, { status: "SETTLED" }, { status: "REVERSED" }, { page: 0 }, { pageSize: 101 },
      { page: 1.5 }, { page: "bad" }, { search: { $ne: null } }, { search: "x".repeat(161) }, { unexpected: true }]) assert.equal(validate(input), 400);
  });
  await check("Cairo day boundaries across winter, summer and DST transition days", async () => {
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" });
    for (const day of ["2026-01-10", "2026-07-10", "2026-04-24", "2026-10-30"]) {
      const start = startOfCairoDay(day);
      const formatted = (time) => {
        const parts = Object.fromEntries(formatter.formatToParts(time).map(({ type, value }) => [type, value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
      };
      assert.equal(formatted(start), day);
      assert.ok(formatted(new Date(start.getTime() - 1)) < day);
    }
  });
  if (!process.argv.includes("--integration")) {
    console.log(`${passed} offline checks passed. Add --integration for MongoDB/API checks and --ui for browser checks.`); return;
  }
  const databaseName = `fr_${randomUUID().replaceAll("-", "")}`;
  let server;
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomUUID();
  try {
    assert.ok(process.env.TEST_MONGODB_URI || process.env.MONGODB_URI, "A MongoDB URI is required.");
    await mongoose.connect(process.env.TEST_MONGODB_URI || process.env.MONGODB_URI, { dbName: databaseName, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    console.log(`Isolated database: ${databaseName}`);
    let serial = 0;
    const makeUser = (role, changes = {}) => User.create({ username: `financial-${++serial}`, fullName: `Financial ${role}`,
      email: `financial-${serial}@${role === "STUDENT" ? "student." : ""}guc.edu.eg`, passwordHash: "test-only", role, ...changes });
    const coordinator = await makeUser("COORDINATOR");
    const administrator = await makeUser("ADMINISTRATOR");
    const advisorUser = await makeUser("ADVISOR");
    const inactive = await makeUser("COORDINATOR", { accountStatus: "INACTIVE" });
    const studentUser = await makeUser("STUDENT");
    const secondUser = await makeUser("STUDENT");
    const advisor = await Advisor.create({ user: advisorUser._id });
    const makeStudent = (user, studentId) => Student.create({ user: user._id, studentId, studentType: "ADVISING", major: "CS", gpa: 2,
      currentSemester: 7, academicStanding: "GOOD_ACADEMIC_STANDING", walletBalance: 500 });
    const student = await makeStudent(studentUser, "64-12345");
    const second = await makeStudent(secondUser, "64-54321");
    const course = await Course.create({ code: "CSEN 199", name: "Financial test course", creditHours: 2, lectureHours: 2, courseType: "CORE", majors: ["CS"] });
    const term = await AcademicTerm.create({ academicYear: "2026/2027", season: "WINTER", termStartDate: "2026-09-01", termEndDate: "2027-02-01",
      teachingStartDate: "2026-09-15", teachingEndDate: "2027-01-15", registrationStartDate: "2026-08-01", registrationEndDate: "2026-08-31",
      advisingDeadline: "2026-08-31", wholeScheduleSwapDeadline: "2026-09-30" });
    const makeRequest = (owner) => ExtraHoursRequest.create({ student: owner._id, requestingAdvisor: advisor._id, academicTerm: term._id,
      requestedItems: [{ course: course._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2, totalCost: 1600, standardCreditHourAllowance: 28, totalAllowedCreditHours: 30,
      eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 28, resultingCreditHours: 30, maximumCreditHours: 31, eligible: true },
      decisionStatus: "APPROVED", settlementStatus: "PAID" });
    const request = await makeRequest(student);
    const secondRequest = await makeRequest(second);
    const statuses = FinancialRecord.schema.path("status").enumValues;
    const records = [];
    for (const [index, status] of statuses.entries()) {
      records.push(await FinancialRecord.create({ student: student._id, extraHoursRequest: request._id,
        recordType: status === "OUTSTANDING" ? "DEFERRED_CHARGE" : status === "REFUNDED" ? "REFUND" : status === "CANCELLED" ? "REVERSAL" : "CHARGE",
        settlementOption: status === "OUTSTANDING" ? "DEFERRED" : index % 2 ? "WALLET" : "GATEWAY", status, amount: 1600,
        relevantDate: new Date(`2026-09-${String(10 + index).padStart(2, "0")}T10:00:00Z`),
        ...(status === "OUTSTANDING" ? { deferredChargeReference: "INST-SEARCH-2026" } : { transactionReference: status === "PAID" ? "TX.[literal]+" : `TX-${status}` }),
        createdBy: coordinator._id }));
    }
    const dayStart = startOfCairoDay("2026-10-01");
    const nextDay = startOfCairoDay("2026-10-02");
    for (const [index, time] of [dayStart.getTime() - 1, dayStart.getTime(), nextDay.getTime() - 1, nextDay.getTime()].entries()) {
      records.push(await FinancialRecord.create({ student: student._id, extraHoursRequest: request._id, recordType: "CHARGE", settlementOption: "WALLET",
        status: "PAID", amount: 1600, relevantDate: new Date(time), transactionReference: `BOUNDARY-${index}` }));
    }
    const otherRecord = await FinancialRecord.create({ student: second._id, extraHoursRequest: secondRequest._id, recordType: "CHARGE",
      settlementOption: "GATEWAY", status: "PAID", amount: 800, transactionReference: "SECOND-STUDENT", relevantDate: "2026-08-01" });
    const reversal = records.find((record) => record.recordType === "REVERSAL");
    await FinancialRecord.updateOne({ _id: reversal._id }, { $set: { reversedFrom: records[1]._id, reversalReason: "Test cancellation" } });

    const app = express(); app.use(express.json()); app.use("/api/financial-records", router);
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = (user, role = user.role) => jwt.sign({ id: String(user._id), role }, process.env.JWT_SECRET);
    const call = async (user, params = {}, recordId, role) => {
      const response = await fetch(`${baseUrl}/api/financial-records${recordId ? `/${recordId}` : ""}?${new URLSearchParams(params)}`,
        { headers: user ? { Authorization: `Bearer ${token(user, role)}` } : {} });
      return { status: response.status, data: await response.json() };
    };
    const snapshot = async () => JSON.stringify(await Promise.all([FinancialRecord, ExtraHoursRequest, Student, WalletTransaction, Schedule].map((Model) => Model.find({}).sort({ _id: 1 }).lean())));
    const before = await snapshot();
    await check("both staff roles list all financial types with correct identity, amounts, references and ordering", async () => {
      for (const user of [coordinator, administrator]) {
        const { status, data } = await call(user);
        assert.equal(status, 200); assert.equal(data.total, 11); assert.equal(data.records.length, 11);
        assert.deepEqual(new Set(data.records.map((row) => row.recordType)), new Set(["CHARGE", "DEFERRED_CHARGE", "REFUND", "REVERSAL"]));
        assert.ok(data.records[0].relevantDate >= data.records[1].relevantDate);
        assert.equal(data.records[0].student.studentId, student.studentId);
      }
    });
    await check("search by student ID, request ID, transaction reference or deferred reference", async () => {
      for (const search of [student.studentId, String(request._id), String(request._id).toUpperCase()]) assert.equal((await call(coordinator, { search })).data.total, 10);
      assert.equal((await call(coordinator, { search: "TX.[literal]+" })).data.total, 1);
      assert.equal((await call(coordinator, { search: "literal" })).data.total, 1);
      assert.equal((await call(coordinator, { search: "inst-search" })).data.total, 1);
      assert.equal((await call(coordinator, { search: "[.*" })).data.total, 0);
      assert.equal((await call(coordinator, { search: second.studentId })).data.records[0].id, String(otherRecord._id));
    });
    await check("settlement/status filters combine with search and preserve all schema statuses", async () => {
      for (const status of statuses) assert.ok((await call(coordinator, { status })).data.records.every((row) => row.status === status));
      for (const settlementOption of ["WALLET", "GATEWAY", "DEFERRED"]) {
        const { data } = await call(coordinator, { settlementOption });
        assert.ok(data.total > 0); assert.ok(data.records.every((row) => row.settlementOption === settlementOption));
      }
      const combined = await call(coordinator, { search: student.studentId, status: "OUTSTANDING", settlementOption: "DEFERRED" });
      assert.equal(combined.data.total, 1); assert.equal(combined.data.records[0].deferredChargeReference, "INST-SEARCH-2026");
      assert.equal((await call(coordinator, { search: second.studentId, status: "FAILED" })).data.total, 0);
    });
    await check("date range includes the whole Cairo day and supports either open end", async () => {
      const params = { dateFrom: "2026-10-01", dateTo: "2026-10-01", status: "PAID", settlementOption: "WALLET", search: student.studentId };
      const { data } = await call(administrator, params);
      assert.deepEqual(data.records.map((row) => row.transactionReference), ["BOUNDARY-2", "BOUNDARY-1"]);
      assert.equal((await call(coordinator, { dateFrom: "2026-10-02" })).data.total, 1);
      assert.equal((await call(coordinator, { dateTo: "2026-08-01" })).data.total, 1);
      assert.equal((await call(coordinator, { dateFrom: "0001-01-01", dateTo: "9999-12-31" })).data.total, 11);
    });
    await check("stable pagination, empty results and out-of-range pages", async () => {
      const first = (await call(coordinator, { pageSize: 2 })).data;
      const secondPage = (await call(coordinator, { pageSize: 2, page: 2 })).data;
      assert.equal(first.totalPages, 6); assert.equal(first.records.length, 2);
      assert.ok(secondPage.records.every((row) => !first.records.some((item) => item.id === row.id)));
      assert.deepEqual((await call(coordinator, { page: 100 })).data.records, []);
    });
    await check("selected-record details include course costs, student, term and reversal link", async () => {
      for (const user of [coordinator, administrator]) {
        const { status, data } = await call(user, {}, String(reversal._id));
        assert.equal(status, 200); assert.equal(data.id, String(reversal._id));
        assert.equal(data.student.email, studentUser.email); assert.equal(data.requestId, String(request._id));
        assert.equal(data.request.items[0].code, course.code); assert.equal(data.request.items[0].subtotal, 1600);
        assert.equal(data.createdBy, coordinator.fullName); assert.equal(data.reversalReason, "Test cancellation");
        assert.equal(data.reversedFrom.id, String(records[1]._id));
        assert.equal(data.passwordHash, undefined); assert.equal(data.student.passwordHash, undefined);
      }
    });
    await check("API rejects unauthenticated, wrong-role, inactive and stale-role access", async () => {
      for (const id of [undefined, String(records[0]._id)]) {
        assert.equal((await call(null, {}, id)).status, 401);
        for (const user of [studentUser, advisorUser, inactive]) assert.equal((await call(user, {}, id)).status, 403);
        assert.equal((await call(studentUser, {}, id, "COORDINATOR")).status, 403);
      }
    });
    await check("invalid filters, malformed IDs and missing records use safe errors", async () => {
      for (const params of [{ status: "BAD" }, { dateFrom: "2026-02-30" }, { dateFrom: "2026-10-02", dateTo: "2026-10-01" }, { pageSize: 101 }, { injected: "value" }]) {
        assert.equal((await call(coordinator, params)).status, 400);
      }
      assert.equal((await call(coordinator, {}, "bad")).status, 400);
      assert.equal((await call(coordinator, {}, String(new mongoose.Types.ObjectId()))).status, 404);
    });
    await check("database failures hide internal diagnostics", async () => {
      const find = FinancialRecord.find; const log = console.error;
      try {
        FinancialRecord.find = () => { throw new Error("private diagnostics"); }; console.error = () => {};
        const result = await call(coordinator);
        assert.equal(result.status, 500); assert.deepEqual(result.data, { message: "Unable to load financial records." });
      } finally { FinancialRecord.find = find; console.error = log; }
    });
    await check("search, filter and detail operations do not modify records or balances", async () => assert.equal(await snapshot(), before));
    if (process.argv.includes("--ui")) {
      const { runFinancialRecordsUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteFinancialRecords.mjs")));
      await runFinancialRecordsUi({ baseUrl, coordinator, administrator, advisorUser, studentUser, token, requestId: String(request._id), check });
    }
    await check("missing request/student references and mismatched request ownership remain readable without wrong details", async () => {
      for (const [owner, reference] of [[student._id, new mongoose.Types.ObjectId()], [new mongoose.Types.ObjectId(), request._id], [student._id, secondRequest._id]]) {
        const orphan = await FinancialRecord.create({ student: owner, extraHoursRequest: reference, recordType: "CHARGE", settlementOption: "WALLET", status: "PAID", amount: 10 });
        const { status, data } = await call(coordinator, {}, String(orphan._id));
        assert.equal(status, 200); assert.equal(data.request, null); assert.equal(data.requestId, String(reference));
      }
    });
    if (process.argv.includes("--seed")) await check("staff seed: two students, searchable examples, all filters, no duplicates or unrelated changes", async () => {
      const { seedFinancialRecords } = require("../seeds/seedFinancialRecords");
      await AcademicTerm.create({ academicYear: "2025/2026", season: "WINTER", termStartDate: "2025-09-01", termEndDate: "2026-02-01",
        teachingStartDate: "2025-09-15", teachingEndDate: "2026-01-15", registrationStartDate: "2025-08-01", registrationEndDate: "2025-08-31",
        advisingDeadline: "2025-08-31", wholeScheduleSwapDeadline: "2025-09-30" });
      const protectedBefore = await snapshot();
      const studentIds = [student.studentId, second.studentId];
      const first = await seedFinancialRecords({ studentIds });
      assert.equal(first.insertedRecords, 34); assert.equal(first.insertedRequests, 34);
      const { data } = await call(coordinator, { search: "PAYMENT-HISTORY-DEMO-V1:", pageSize: 100 });
      assert.equal(data.total, 34);
      assert.deepEqual(new Set(data.records.map((row) => row.settlementOption)), new Set(["WALLET", "GATEWAY", "DEFERRED"]));
      assert.deepEqual(new Set(data.records.map((row) => row.status)), new Set(statuses));
      assert.deepEqual(new Set(data.records.map((row) => row.student.studentId)), new Set(studentIds));
      assert.ok(data.records.every((row) => row.academicTerm?.academicYear === "2025/2026"));
      for (const example of first.examples) {
        assert.equal((await call(coordinator, { search: example.transactionReference })).data.total, 1);
        assert.equal((await call(coordinator, { search: example.deferredChargeReference })).data.total, 1);
        assert.equal((await call(coordinator, { search: example.requestId })).data.total, 1);
        assert.equal((await call(coordinator, { search: example.studentId, dateFrom: example.dateFrom, dateTo: example.dateTo })).data.total, 17);
        const deferred = (await call(coordinator, { search: example.deferredChargeReference })).data.records[0];
        const detail = (await call(administrator, {}, deferred.id)).data;
        assert.equal(detail.student.studentId, example.studentId); assert.equal(detail.request.items[0].code, course.code);
      }
      const changed = data.records.find((row) => row.status === "PENDING");
      await FinancialRecord.updateOne({ _id: changed.id }, { $set: { status: "FAILED" } }, { runValidators: true });
      const seededBefore = await snapshot();
      const secondRun = await seedFinancialRecords({ studentIds });
      assert.equal(secondRun.insertedRecords, 0); assert.equal(secondRun.insertedRequests, 0);
      assert.equal(await snapshot(), seededBefore);
      const [originalRecords, originalRequests, originalStudents] = JSON.parse(protectedBefore);
      for (const [Model, documents] of [[FinancialRecord, originalRecords], [ExtraHoursRequest, originalRequests], [Student, originalStudents]]) {
        for (const document of documents) assert.deepEqual(JSON.parse(JSON.stringify(await Model.findById(document._id).lean())), document);
      }
      await assert.rejects(seedFinancialRecords({ studentIds: [student.studentId, student.studentId] }), /distinct student IDs/);
      await assert.rejects(seedFinancialRecords({ studentIds: ["bad"] }), /XX-XXXXX/);
      const countBefore = await FinancialRecord.countDocuments({});
      await assert.rejects(seedFinancialRecords({ studentIds: [student.studentId, "99-99999"] }), /Existing advising student/);
      assert.equal(await FinancialRecord.countDocuments({}), countBefore);
    });
    console.log(`${passed} financial-record checks passed.`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName && /^fr_[a-f0-9]{32}$/.test(databaseName)) {
        for (const Model of [FinancialRecord, ExtraHoursRequest, Student, User, Advisor, Course, AcademicTerm]) {
          await Model.deleteMany({}); assert.equal(await Model.countDocuments({}), 0);
        }
        console.log(`Removed and verified all fixture documents in ${databaseName}.`);
      }
    } finally { await mongoose.disconnect(); }
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
