// Uses controlled models by default; --integration uses a disposable MongoDB database.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const AcademicTerm = require("../../src/models/AcademicTerm");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Advisor = require("../../src/models/Advisor");
const Course = require("../../src/models/Course");
const router = require("../../src/routes/advisingStudentRoutes");
const { installControlledModels } = require("./req69TestDatabase");

const create = (Model, input) => new Model(input).save();
let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };

(async () => {
  const integration = process.argv.includes("--integration");
  const databaseName = `ph_${randomUUID().replaceAll("-", "")}`;
  let restore;
  let server;
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomUUID();
  try {
    if (integration) {
      // Match the application's DNS configuration for the Atlas SRV lookup.
      require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
      const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
      assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
      await mongoose.connect(uri, { dbName: databaseName, serverSelectionTimeoutMS: 10000 });
      assert.equal(mongoose.connection.name, databaseName);
      console.log(`Isolated database: ${databaseName}`);
    } else restore = installControlledModels();

    let serial = 0;
    const makeUser = (input = {}) => {
      const username = `history-${++serial}`;
      const role = input.role || "STUDENT";
      return create(User, { username, fullName: "History Student", passwordHash: "test-only-hash",
        email: `${username}@${role === "STUDENT" ? "student." : ""}guc.edu.eg`, role, ...input });
    };
    const makeStudent = async (input = {}, userInput = {}) => {
      const user = await makeUser(userInput);
      const student = await create(Student, { user: user._id, studentId: `64-${String(serial).padStart(5, "0")}`,
        studentType: "ADVISING", major: "CS", gpa: 2, currentSemester: 5,
        academicStanding: "GOOD_ACADEMIC_STANDING", ...input });
      return { user, student };
    };
    const owner = await makeStudent();
    const other = await makeStudent();
    const normal = await makeStudent({ studentType: "NORMAL" });
    const inactive = await makeStudent({}, { accountStatus: "INACTIVE" });
    const missing = await makeUser();
    const term = await create(AcademicTerm, { academicYear: "2026/2027", season: "WINTER",
      termStartDate: "2026-09-01", termEndDate: "2027-02-01",
      teachingStartDate: "2026-09-15", teachingEndDate: "2027-01-15",
      registrationStartDate: "2026-08-01", registrationEndDate: "2026-08-31",
      advisingDeadline: "2026-08-31", wholeScheduleSwapDeadline: "2026-09-30" });
    const advisor = new mongoose.Types.ObjectId();
    const course = new mongoose.Types.ObjectId();
    const makeRequest = (student, input = {}) => create(ExtraHoursRequest, {
      student: student._id, requestingAdvisor: advisor, academicTerm: term._id,
      requestedItems: [{ course, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2, standardCreditHourAllowance: 20, totalAllowedCreditHours: 22, totalCost: 1600,
      eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false,
        currentCreditHours: 20, resultingCreditHours: 22, maximumCreditHours: 34, eligible: true }, ...input,
    });
    const ownRequest = await makeRequest(owner.student);
    const otherRequest = await makeRequest(other.student);
    for (const [index, status] of ["OUTSTANDING", "REMOVED", "SETTLED"].entries()) {
      await makeRequest(owner.student, { requestStatus: status === "REMOVED" ? "WITHDRAWN" : "OPEN",
        deferredCharge: { status, amount: 1600, installmentReference: `INST-${index}`,
          confirmedAt: new Date(`2026-10-0${index + 1}T12:00:00Z`) } });
    }
    // Unknown date/amount must stay unknown, rather than appearing as zero or today's date.
    await makeRequest(owner.student, { deferredCharge: { status: "OUTSTANDING" } });
    await makeRequest(other.student, { deferredCharge: { status: "SETTLED", amount: 999 } });
    for (const [index, status] of FinancialRecord.schema.path("status").enumValues.entries()) {
      await create(FinancialRecord, { student: owner.student._id, extraHoursRequest: ownRequest._id,
        recordType: index === 5 ? "REFUND" : index === 6 ? "REVERSAL" : "CHARGE", amount: 1600,
        settlementOption: index % 2 ? "GATEWAY" : "WALLET", status,
        relevantDate: new Date(`2026-10-0${index + 1}T10:00:00Z`), transactionReference: `PAY-${index}` });
    }
    await create(FinancialRecord, { student: owner.student._id, extraHoursRequest: ownRequest._id,
      recordType: "DEFERRED_CHARGE", amount: 1600, settlementOption: "DEFERRED", status: "OUTSTANDING" });
    await create(FinancialRecord, { student: other.student._id, extraHoursRequest: otherRequest._id,
      recordType: "CHARGE", amount: 999, settlementOption: "GATEWAY", status: "PAID" });

    const snapshot = async () => JSON.stringify(await Promise.all([
      FinancialRecord.find({}).sort({ _id: 1 }).lean(), ExtraHoursRequest.find({}).sort({ _id: 1 }).lean(),
      Student.find({}).sort({ _id: 1 }).lean(),
    ]));
    const before = await snapshot();
    const app = express();
    app.use(express.json());
    app.use("/api/advising-students", router);
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET);
    const request = async (user, suffix = "", method = "GET") => {
      const response = await fetch(`${baseUrl}/api/advising-students/me/payment-history${suffix}`, {
        method, headers: user ? { Authorization: `Bearer ${token(user)}` } : {},
      });
      return { status: response.status, data: response.headers.get("content-type")?.includes("json") ? await response.json() : null };
    };
    await check("own history, all payment statuses and settlement methods, newest first", async () => {
      const { status, data } = await request(owner.user);
      assert.equal(status, 200);
      assert.equal(data.payments.length, 7);
      assert.deepEqual(data.payments.map((row) => row.reference), [6, 5, 4, 3, 2, 1, 0].map((n) => `PAY-${n}`));
      assert.deepEqual(new Set(data.payments.map((row) => row.status)), new Set(FinancialRecord.schema.path("status").enumValues));
      assert.deepEqual(new Set(data.payments.map((row) => row.settlementOption)), new Set(["WALLET", "GATEWAY"]));
      assert.equal(data.payments[0].relatedRequest.academicTerm.season, "WINTER");
      assert.equal(data.payments[0].relatedRequest.id, String(ownRequest._id));
      assert.equal(data.payments[0].amount, 1600);
    });
    await check("deferred statuses, withdrawn history, no duplicate ledger charges, missing data", async () => {
      const { data } = await request(owner.user);
      assert.equal(data.deferredCharges.length, 4);
      assert.deepEqual(new Set(data.deferredCharges.map((row) => row.status)), new Set(["OUTSTANDING", "REMOVED", "SETTLED"]));
      assert.ok(data.deferredCharges.every((row) => row.settlementOption === "DEFERRED"));
      assert.deepEqual(new Set(data.deferredCharges.map((row) => row.reference)), new Set(["INST-2", "INST-1", "INST-0", null]));
      if (integration) assert.deepEqual(data.deferredCharges.map((row) => row.reference), ["INST-2", "INST-1", "INST-0", null]);
      const unknown = data.deferredCharges.find((row) => row.reference === null);
      assert.equal(unknown.date, null);
      assert.equal(unknown.amount, null);
    });
    await check("authentication, roles, inactive accounts, normal students, missing profiles", async () => {
      assert.equal((await request()).status, 401);
      for (const role of ["ADVISOR", "COORDINATOR", "ADMINISTRATOR"]) {
        assert.equal((await request(await makeUser({ role }))).status, 403);
      }
      assert.equal((await request(normal.user)).status, 403);
      assert.equal((await request(inactive.user)).status, 403);
      assert.equal((await request(missing)).status, 404);
    });
    await check("student isolation, empty history, client-supplied identifiers rejected", async () => {
      const { data } = await request(other.user);
      assert.equal(data.payments.length, 1);
      assert.equal(data.payments[0].amount, 999);
      assert.equal(data.deferredCharges.length, 1);
      const empty = await makeStudent();
      assert.deepEqual((await request(empty.user)).data, { payments: [], deferredCharges: [] });
      for (const query of ["?studentId=64-99999", "?student=bad", "?status=BAD"]) {
        assert.equal((await request(owner.user, query)).status, 400);
      }
      assert.equal((await request(owner.user, "", "PATCH")).status, 404);
    });
    // makeStudent above adds a profile; take a fresh snapshot for repeated read checks.
    const beforeReads = await snapshot();
    await request(owner.user); await request(owner.user); await request(other.user);
    await check("repeated reads do not change financial records, requests, or wallet balances", async () => {
      assert.equal(await snapshot(), beforeReads);
      assert.equal(JSON.parse(before)[0].length, 9);
    });
    await check("Joi/Mongoose enum constraints remain intact", async () => {
      const invalid = new FinancialRecord({ student: owner.student._id, extraHoursRequest: ownRequest._id,
        recordType: "CHARGE", amount: 10, settlementOption: "INVALID", status: "INVALID" });
      const error = await invalid.validate().then(() => null, (error) => error);
      assert.ok(error.errors.status); assert.ok(error.errors.settlementOption);
    });
    await check("database failures return a safe API error", async () => {
      const originalFind = FinancialRecord.find;
      const originalLog = console.error;
      try {
        FinancialRecord.find = () => { throw new Error("private database diagnostics"); };
        console.error = () => {};
        const result = await request(owner.user);
        assert.equal(result.status, 500);
        assert.deepEqual(result.data, { message: "Unable to load your payment and deferred-charge history." });
      } finally { FinancialRecord.find = originalFind; console.error = originalLog; }
    });
    if (integration) await check("missing and cross-student request references never reveal another student's term", async () => {
      const isolated = await makeStudent();
      for (const reference of [otherRequest._id, new mongoose.Types.ObjectId()]) {
        await create(FinancialRecord, { student: isolated.student._id, extraHoursRequest: reference,
          recordType: "CHARGE", amount: 50, settlementOption: "WALLET", status: "PAID" });
      }
      const { data } = await request(isolated.user);
      assert.equal(data.payments.length, 2);
      assert.ok(data.payments.every((row) => row.relatedRequest === null));
    });
    if (integration && process.argv.includes("--seed")) await check("demo seed: complete history, safe reruns, preserved wallets and unrelated records", async () => {
      const { seedPaymentHistory } = require("../seeds/seedPaymentHistory");
      const demo = await makeStudent();
      const advisorUser = await makeUser({ role: "ADVISOR" });
      await create(Advisor, { user: advisorUser._id });
      await create(Course, { code: "CSEN 199", name: "Seed test course", creditHours: 2, lectureHours: 2,
        courseType: "CORE", majors: ["CS"] });
      await create(AcademicTerm, { academicYear: "2025/2026", season: "SUMMER",
        termStartDate: "2026-07-01", termEndDate: "2026-08-30", teachingStartDate: "2026-07-05",
        teachingEndDate: "2026-08-25", registrationStartDate: "2026-06-01", registrationEndDate: "2026-06-25",
        advisingDeadline: "2026-06-25", wholeScheduleSwapDeadline: "2026-07-05" });
      const protectedBefore = await snapshot();
      const first = await seedPaymentHistory({ studentId: demo.student.studentId });
      assert.equal(first.insertedRequests, 17);
      assert.equal(first.insertedRecords, 17);
      const { data } = await request(demo.user);
      assert.equal(data.payments.length, 14);
      assert.equal(data.deferredCharges.length, 3);
      for (const method of ["WALLET", "GATEWAY"]) {
        assert.deepEqual(new Set(data.payments.filter((row) => row.settlementOption === method).map((row) => row.status)),
          new Set(FinancialRecord.schema.path("status").enumValues));
      }
      assert.deepEqual(new Set(data.deferredCharges.map((row) => row.status)), new Set(["OUTSTANDING", "REMOVED", "SETTLED"]));
      assert.ok([...data.payments, ...data.deferredCharges].every((row) => row.relatedRequest?.academicTerm));
      // A tester's lifecycle edits survive a rerun.
      const pending = data.payments.find((row) => row.status === "PENDING");
      await FinancialRecord.updateOne({ _id: pending.id }, { $set: { status: "FAILED" } }, { runValidators: true });
      const seededBefore = await snapshot();
      const second = await seedPaymentHistory({ studentId: demo.student.studentId });
      assert.equal(second.insertedRequests, 0);
      assert.equal(second.insertedRecords, 0);
      assert.equal(await snapshot(), seededBefore);
      const [oldRecords, oldRequests, oldStudents] = JSON.parse(protectedBefore);
      for (const [Model, documents] of [[FinancialRecord, oldRecords], [ExtraHoursRequest, oldRequests], [Student, oldStudents]]) {
        for (const document of documents) assert.deepEqual(JSON.parse(JSON.stringify(await Model.findById(document._id).lean())), document);
      }
      await assert.rejects(seedPaymentHistory({ studentId: normal.student.studentId }), /existing advising student/);
      await assert.rejects(seedPaymentHistory({ studentId: "bad" }), /XX-XXXXX/);
    });
    if (process.argv.includes("--ui")) {
      const { runPaymentHistoryUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuitePaymentHistory.mjs")));
      await runPaymentHistoryUi({ baseUrl, user: owner.user, token: token(owner.user), check });
    }
    console.log(`${passed} payment history checks passed (${integration ? "MongoDB" : "controlled models"}).`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (restore) restore();
    try {
      if (integration && mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName &&
          /^ph_[a-f0-9]{32}$/.test(databaseName)) {
        // The configured Atlas account permits document deletion but not dropping databases.
        // Only this invocation's randomly named database is eligible for cleanup.
        for (const Model of [User, Student, AcademicTerm, ExtraHoursRequest, FinancialRecord, Advisor, Course]) {
          await Model.deleteMany({});
          assert.equal(await Model.countDocuments({}), 0);
        }
        console.log(`Removed all test documents from isolated database: ${databaseName}`);
      }
    } finally {
      if (integration) await mongoose.disconnect();
    }
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });

