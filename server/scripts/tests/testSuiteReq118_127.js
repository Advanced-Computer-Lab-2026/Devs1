#!/usr/bin/env node
/* eslint-disable no-console */
// Requirements 118 and 127. All database fixtures use an in-memory replica set.
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const {
  startDb, stopDb, buildApp, bearer, createRunner, models,
} = require("./helpers/slotChangeTestDb");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Advisor = require("../../src/models/Advisor");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Notification = require("../../src/models/Notification");
const WalletTransaction = require("../../src/models/WalletTransaction");
const { sendDueProbationWarnings, WARNING_TYPE } = require("../../src/services/probationWarningService");
const { sendProbationWarningEmail } = require("../../src/services/emailService");
const { validateFinancialRecordExportQuery } = require("../../src/validators/financialRecordValidator");
const { AcademicTerm, Course, Student, User } = models;

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-07-01T12:00:00.000Z");
let emailCalls = [];
let coordinator;
let administrator;
let advisor;
let studentUser;
let student;
let controlStudentUser;
let controlStudent;
let futureStudentUser;
let futureStudent;
let termOne;
let termTwo;
let termThree;
let course;
let app;
let apiServer;

const makeUser = (role, serial, extra = {}) => User.create({
  username: `req118-127-${serial}`,
  fullName: `Req 118-127 ${serial}`,
  email: `${serial}@${role === "STUDENT" ? "student." : ""}guc.edu.eg`,
  passwordHash: "test-only",
  role,
  ...extra,
});

const makeStudent = (user, studentId) => Student.create({
  user: user._id,
  studentId,
  studentType: "ADVISING",
  major: "CS",
  gpa: 5,
  currentSemester: 6,
  academicStanding: "PROBATION",
  enrollmentStatus: "ACTIVE",
  walletBalance: 0,
});

const makeTerm = (academicYear, season, endDate) => AcademicTerm.create({
  academicYear,
  season,
  termStartDate: new Date(endDate.getTime() - 150 * DAY),
  termEndDate: endDate,
  teachingStartDate: new Date(endDate.getTime() - 135 * DAY),
  teachingEndDate: new Date(endDate.getTime() - 10 * DAY),
  registrationStartDate: new Date(endDate.getTime() - 180 * DAY),
  registrationEndDate: new Date(endDate.getTime() - 160 * DAY),
  advisingDeadline: new Date(endDate.getTime() - 140 * DAY),
  wholeScheduleSwapDeadline: new Date(endDate.getTime() - 130 * DAY),
});

const makeCourse = (code) => Course.create({
  code,
  name: `Req 118-127 ${code}`,
  creditHours: 2,
  lectureHours: 2,
  courseType: "CORE",
  majors: ["CS"],
});

const addGrade = async (owner, term, grade, status, code) => {
  const gradedCourse = await makeCourse(code);
  return AcademicRecord.create({
    student: owner._id,
    course: gradedCourse._id,
    academicTerm: term._id,
    status,
    grade,
    creditHours: 2,
    attemptType: "REGULAR",
  });
};

const makeExtraHoursRequest = (owner, term, staffAdvisor, courseDoc) => ExtraHoursRequest.create({
  student: owner._id,
  requestingAdvisor: staffAdvisor._id,
  academicTerm: term._id,
  requestedItems: [{ course: courseDoc._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
  totalRequestedHours: 2,
  standardCreditHourAllowance: 28,
  totalAllowedCreditHours: 30,
  totalCost: 1600,
  eligibilitySnapshot: {
    academicStanding: "GOOD_ACADEMIC_STANDING",
    probationStudent: false,
    graduatingWithinOneYear: false,
    currentCreditHours: 28,
    resultingCreditHours: 30,
    maximumCreditHours: 31,
    eligible: true,
  },
  decisionStatus: "APPROVED",
  settlementStatus: "PAID",
});

const addFinancialRecord = (owner, extraHoursRequest, changes = {}) => FinancialRecord.create({
  student: owner._id,
  extraHoursRequest: extraHoursRequest._id,
  recordType: "CHARGE",
  amount: 1600,
  settlementOption: "WALLET",
  status: "PAID",
  relevantDate: new Date("2026-09-30T22:30:00.000Z"),
  ...changes,
});

const validateExport = (query) => {
  let status = 200;
  validateFinancialRecordExportQuery({ query }, { status(code) { status = code; return this; }, json() {} }, () => {});
  return status;
};

(async () => {
  const { test, finish } = createRunner("Requirements 118 and 127");
  try {
    await startDb();
    await Promise.all([AcademicTerm, Course, User, Student, AcademicRecord, Notification, FinancialRecord, ExtraHoursRequest, Advisor]
      .map((Model) => Model.syncIndexes()));

    coordinator = await makeUser("COORDINATOR", "coordinator");
    administrator = await makeUser("ADMINISTRATOR", "administrator");
    const advisorUser = await makeUser("ADVISOR", "advisor");
    advisor = await Advisor.create({ user: advisorUser._id });
    studentUser = await makeUser("STUDENT", "student");
    student = await makeStudent(studentUser, "71-12345");
    controlStudentUser = await makeUser("STUDENT", "control");
    controlStudent = await makeStudent(controlStudentUser, "71-54321");
    futureStudentUser = await makeUser("STUDENT", "future");
    futureStudent = await makeStudent(futureStudentUser, "71-11111");
    termOne = await makeTerm("2025/2026", "WINTER", new Date("2026-02-01T00:00:00.000Z"));
    termTwo = await makeTerm("2025/2026", "SPRING", new Date("2026-06-01T00:00:00.000Z"));
    termThree = await makeTerm("2025/2026", "SUMMER", new Date("2026-08-31T00:00:00.000Z"));
    const futureWinter = await makeTerm("2026/2027", "WINTER", new Date("2027-02-01T00:00:00.000Z"));
    const futureSpring = await makeTerm("2026/2027", "SPRING", new Date("2027-06-01T00:00:00.000Z"));
    course = await makeCourse("CSEN 118");
    await addGrade(student, termOne, "F", "FAILED", "CSEN 118A");
    await addGrade(student, termTwo, "F", "FAILED", "CSEN 118B");
    await addGrade(student, termThree, "A+", "COMPLETED", "CSEN 118C");
    await addGrade(controlStudent, termOne, "F", "FAILED", "CSEN 118D");
    await addGrade(controlStudent, termTwo, "A+", "COMPLETED", "CSEN 118E");
    await addGrade(futureStudent, futureWinter, "F", "FAILED", "CSEN 118H");
    await addGrade(futureStudent, futureSpring, "F", "FAILED", "CSEN 118I");

    app = buildApp();

    await test("Req 118 sends the warning after the second completed probation semester, with the required consequence", async () => {
      emailCalls = [];
      const totals = await sendDueProbationWarnings({
        now: NOW,
        emailSender: async (email, text) => emailCalls.push({ email, text }),
        logger: { log() {}, error() {} },
      });
      assert.deepEqual(totals, { eligibleWarnings: 1, sent: 1, failed: 0 });
      assert.equal(emailCalls.length, 1);
      assert.equal(emailCalls[0].email, studentUser.email);
      assert.match(emailCalls[0].text, /two consecutive semesters/i);
      assert.match(emailCalls[0].text, /Winter 2025\/2026 and Spring 2025\/2026/);
      assert.match(emailCalls[0].text, /do not leave probation in the following semester/i);
      assert.match(emailCalls[0].text, /exposed to termination from the university/i);
      const warning = await Notification.findOne({ type: WARNING_TYPE, recipient: studentUser._id }).lean();
      assert.deepEqual(warning.channels, ["EMAIL"]);
      assert.equal(warning.emailDeliveryStatus, "SENT");
      assert.equal(String(warning.relatedEntity.entityId), String(termTwo._id));
      assert.equal(await Notification.countDocuments({ type: WARNING_TYPE, recipient: controlStudentUser._id }), 0,
        "one probation semester followed by a good standing semester is not consecutive");
      assert.equal(await Notification.countDocuments({ type: WARNING_TYPE, recipient: futureStudentUser._id }), 0,
        "a warning is not sent before the second term has ended");
    });

    await test("Req 118 repeated and concurrent job runs do not send duplicate warning emails", async () => {
      const calls = [];
      await Promise.all([1, 2, 3].map(() => sendDueProbationWarnings({
        now: NOW,
        emailSender: async (email, text) => calls.push({ email, text }),
        logger: { log() {}, error() {} },
      })));
      assert.equal(calls.length, 0);
      assert.equal(await Notification.countDocuments({ type: WARNING_TYPE, recipient: studentUser._id }), 1);
    });

    await test("Req 118 formats the outgoing Gmail message without making a network call", async () => {
      const originalCreateTransport = nodemailer.createTransport;
      const previousMode = process.env.EMAIL_MODE;
      const previousUser = process.env.EMAIL_USER;
      const previousPassword = process.env.EMAIL_APP_PASSWORD;
      let sentMessage;
      process.env.EMAIL_MODE = "gmail";
      process.env.EMAIL_USER = "sender@guc.edu.eg";
      process.env.EMAIL_APP_PASSWORD = "test-only";
      nodemailer.createTransport = (options) => {
        assert.equal(options.service, "gmail");
        assert.equal(options.auth.user, process.env.EMAIL_USER);
        return { sendMail: async (message) => { sentMessage = message; } };
      };
      try {
        await sendProbationWarningEmail(studentUser.email, "Probation warning test message.");
      } finally {
        nodemailer.createTransport = originalCreateTransport;
        if (previousMode === undefined) delete process.env.EMAIL_MODE; else process.env.EMAIL_MODE = previousMode;
        if (previousUser === undefined) delete process.env.EMAIL_USER; else process.env.EMAIL_USER = previousUser;
        if (previousPassword === undefined) delete process.env.EMAIL_APP_PASSWORD; else process.env.EMAIL_APP_PASSWORD = previousPassword;
      }
      assert.deepEqual(sentMessage, {
        from: "sender@guc.edu.eg",
        to: studentUser.email,
        subject: "GUC Academic Probation Warning",
        text: "Probation warning test message.",
      });
    });

    await test("Req 118 retries a failed email later and records valid Mongoose delivery states", async () => {
      const failedUser = await makeUser("STUDENT", "retry");
      const failedStudent = await makeStudent(failedUser, "71-99999");
      await addGrade(failedStudent, termOne, "F", "FAILED", "CSEN 118F");
      await addGrade(failedStudent, termTwo, "F", "FAILED", "CSEN 118G");
      let attempts = 0;
      const failOnce = async () => { attempts += 1; if (attempts === 1) throw new Error("mail temporarily unavailable"); };
      const logger = { log() {}, error() {} };
      assert.deepEqual(await sendDueProbationWarnings({ now: NOW, emailSender: failOnce, logger }),
        { eligibleWarnings: 2, sent: 0, failed: 1 });
      const failed = await Notification.findOne({ type: WARNING_TYPE, recipient: failedUser._id }).lean();
      assert.equal(failed.emailDeliveryStatus, "FAILED");
      await sendDueProbationWarnings({ now: NOW, emailSender: failOnce, logger });
      assert.equal(attempts, 1, "failed email is not retried repeatedly within its retry window");
      await sendDueProbationWarnings({ now: new Date(NOW.getTime() + 60 * 60 * 1000), emailSender: failOnce, logger });
      const retried = await Notification.findById(failed._id).lean();
      assert.equal(attempts, 2);
      assert.equal(retried.emailDeliveryStatus, "SENT");
    });

    await test("Req 118 does not send a stale warning after the following semester has ended", async () => {
      const staleUser = await makeUser("STUDENT", "stale");
      const staleStudent = await makeStudent(staleUser, "71-22222");
      await addGrade(staleStudent, termOne, "F", "FAILED", "CSEN 118J");
      await addGrade(staleStudent, termTwo, "F", "FAILED", "CSEN 118K");
      await addGrade(staleStudent, termThree, "A+", "COMPLETED", "CSEN 118L");
      const calls = [];
      await sendDueProbationWarnings({
        now: new Date("2026-09-01T00:00:00.000Z"),
        emailSender: async (email, text) => calls.push({ email, text }),
        logger: { log() {}, error() {} },
      });
      assert.equal(calls.some((call) => call.email === staleUser.email), false);
      assert.equal(await Notification.countDocuments({ type: WARNING_TYPE, recipient: staleUser._id }), 0);
    });

    const termForRequests = termThree;
    const firstRequest = await makeExtraHoursRequest(student, termForRequests, advisor, course);
    const controlRequest = await makeExtraHoursRequest(controlStudent, termForRequests, advisor, course);
    const recordOne = await addFinancialRecord(student, firstRequest, { transactionReference: "PAYMENT-ONE" });
    const recordTwo = await addFinancialRecord(student, firstRequest, { transactionReference: "=HYPERLINK(\"https://example.test\")" });
    const deferredRecord = await addFinancialRecord(controlStudent, controlRequest, {
      recordType: "DEFERRED_CHARGE", settlementOption: "DEFERRED", status: "OUTSTANDING", deferredChargeReference: "INST-127",
      relevantDate: new Date("2026-10-02T12:00:00.000Z"),
    });

    const tokenFor = (user, role = user.role) => bearer({ id: String(user._id), role });
    const recordsBefore = await FinancialRecord.countDocuments({});

    await test("Req 127 validates filters using the existing date, status and settlement rules", async () => {
      assert.equal(validateExport({}), 200);
      assert.equal(validateExport({ search: student.studentId, dateFrom: "2026-10-01", dateTo: "2026-10-01", status: "PAID", settlementOption: "WALLET" }), 200);
      for (const query of [
        { status: "SETTLED" }, { settlementOption: "CASH" }, { dateFrom: "2026-02-30" },
        { dateFrom: "2026-10-02", dateTo: "2026-10-01" }, { page: 2 }, { unexpected: true },
      ]) assert.equal(validateExport(query), 400);
    });

    await test("Req 127 exports every matching filtered record, not only the current page, as safe CSV", async () => {
      for (const staff of [coordinator, administrator]) {
        const response = await request(app).get("/api/financial-records/export.csv")
          .set("Authorization", tokenFor(staff))
          .query({ search: student.studentId, dateFrom: "2026-10-01", dateTo: "2026-10-01", status: "PAID", settlementOption: "WALLET" });
        assert.equal(response.status, 200);
        assert.match(response.headers["content-type"], /text\/csv/);
        assert.match(response.headers["content-disposition"], /extra-hours-financial-records\.csv/);
        assert.match(response.text, /"Record ID","Student name","Student ID","Request ID","Record type","Amount \(EGP\)"/);
        assert.match(response.text, /PAYMENT-ONE/);
        assert.match(response.text, /'=?HYPERLINK/);
        assert.equal(response.text.split("\r\n").length, 3, "header and both matching rows are present");
        assert.doesNotMatch(response.text, /INST-127|OUTSTANDING/);
        assert.match(response.text, new RegExp(String(recordOne._id)));
        assert.match(response.text, new RegExp(String(recordTwo._id)));
        assert.doesNotMatch(response.text, new RegExp(String(deferredRecord._id)));
      }
    });

    await test("Req 127 enforces staff authorization and rejects invalid or page-only export parameters", async () => {
      const studentToken = tokenFor(studentUser);
      const advisorUser = await User.findOne({ role: "ADVISOR" });
      for (const [authorization, expected] of [[null, 401], [studentToken, 403], [tokenFor(advisorUser), 403]]) {
        const call = request(app).get("/api/financial-records/export.csv");
        if (authorization) call.set("Authorization", authorization);
        assert.equal((await call).status, expected);
      }
      assert.equal((await request(app).get("/api/financial-records/export.csv").set("Authorization", tokenFor(coordinator)).query({ page: 2 })).status, 400);
      assert.equal((await request(app).get("/api/financial-records/export.csv").set("Authorization", tokenFor(coordinator)).query({ status: "BAD" })).status, 400);
      assert.equal(await FinancialRecord.countDocuments({}), recordsBefore, "export is read-only");
      assert.equal(String(recordOne.extraHoursRequest), String(firstRequest._id));
    });

    if (process.argv.includes("--ui")) {
      const { runReq127Ui } = await import("../../../client/testSuiteReq127Ui.mjs");
      apiServer = await new Promise((resolve) => {
        const server = app.listen(0, "127.0.0.1", () => resolve(server));
      });
      await runReq127Ui({
        baseUrl: `http://127.0.0.1:${apiServer.address().port}`,
        coordinator,
        token: tokenFor,
      });
    }
    finish();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
