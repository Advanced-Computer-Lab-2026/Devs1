const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

// All persistence is confined to disposable MongoDB; email transport is simulated.
const emailService = require("../../src/services/emailService");
const configuredEmailSender = emailService.sendProbationWarningEmail;
let failEmail = false;
const deliveries = [];
emailService.sendProbationWarningEmail = async (email, message) => {
  if (failEmail) throw new Error("Simulated mail outage");
  deliveries.push({ email, message });
};
process.env.JWT_SECRET = "isolated-probation-login-test";
process.env.PROBATION_WARNING_EMAIL_ENABLED = "true";
const authRoutes = require("../../src/routes/authRoutes");
const { sendDueProbationWarnings } = require("../../src/services/probationWarningService");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Course = require("../../src/models/Course");
const AcademicRecord = require("../../src/models/AcademicRecord");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Notification = require("../../src/models/Notification");
const app = express();
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/notifications", require("../../src/routes/notificationRoutes"));

(async () => {
  const db = await MongoMemoryServer.create();
  try {
    await mongoose.connect(db.getUri(), { dbName: "login-probation-warning-test" });
    await Notification.init();
    const password = "TestPassword123!";
    const passwordHash = await bcrypt.hash(password, 4);
    const term = (season, start, end) => AcademicTerm.create({
      academicYear: "2020/2021", season, termStartDate: start, termEndDate: end,
      teachingStartDate: start, teachingEndDate: end,
      registrationStartDate: start, registrationEndDate: end,
      advisingDeadline: end, wholeScheduleSwapDeadline: end,
    });
    const winter = await term("WINTER", "2020-10-01", "2021-01-30");
    const spring = await term("SPRING", "2021-02-01", "2021-06-30");
    const courses = await Course.create([
      { code: "CSEN 101", name: "Course One", courseType: "CORE", creditHours: 2, lectureHours: 2 },
      { code: "CSEN 102", name: "Course Two", courseType: "CORE", creditHours: 2, lectureHours: 2 },
    ]);
    let index = 0;
    const student = async ({ type = "ADVISING", grades = ["F", "F"], standing = "PROBATION", enrollmentStatus = "ACTIVE" } = {}) => {
      const n = ++index;
      const user = await User.create({ username: `student${n}`, fullName: `Student ${n}`, email: `student${n}@student.guc.edu.eg`, passwordHash, role: "STUDENT" });
      const profile = await Student.create({ user: user._id, studentId: `61-${String(n).padStart(5, "0")}`, studentType: type,
        major: "CS", gpa: 5, currentSemester: 5, academicStanding: standing, enrollmentStatus });
      await AcademicRecord.create(grades.map((grade, i) => ({ student: profile._id, course: courses[i]._id,
        academicTerm: [winter, spring][i]._id, status: grade === "F" ? "FAILED" : "COMPLETED", grade, creditHours: 2 })));
      return { user, profile };
    };
    const eligible = await student();
    const login = (user, supplied = password) => request(app).post("/api/auth/login").send({ email: user.email, password: supplied });
    const warnings = user => Notification.find({ recipient: user._id, type: "PROBATION_WARNING_EMAIL", dedupeKey: /\|Login:/ }).lean();

    let token, savedId;
    for (let i = 0; i < 2; i++) {
      const response = await login(eligible.user);
      assert.equal(response.status, 200);
      assert(response.body.token);
      assert.equal(response.body.user.studentType, "ADVISING");
      assert.equal(response.body.user.probationWarning, undefined);
      assert.match(response.body.probationWarning.message, /has been sent to your GUC email address/);
      assert.match(response.body.probationWarning.message, /Please check your inbox/);
      token = response.body.token;
      savedId = response.body.probationWarning.id;
    }
    assert.equal(deliveries.length, 2);
    assert.equal((await warnings(eligible.user)).length, 2);
    assert(deliveries.every(item => item.email === eligible.user.email && /two consecutive semesters/.test(item.message)));
    console.log("PASS each successful eligible login sends and persists a separate warning");
    const list = await request(app).get("/api/notifications").set("Authorization", `Bearer ${token}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.notifications.length, 2);
    assert(list.body.notifications.every(item => item.type === "PROBATION_WARNING_EMAIL_SENT" && !item.isRead));
    assert.equal((await request(app).patch(`/api/notifications/${savedId}/read`).set("Authorization", `Bearer ${token}`)).status, 200);
    const reread = await request(app).get("/api/notifications").set("Authorization", `Bearer ${token}`);
    assert(reread.body.notifications.find(item => item._id === savedId).isRead);
    assert.equal(reread.body.notifications.length, 2);
    assert.equal((await request(app).get("/api/notifications")).status, 401);
    console.log("PASS saved notifications survive reads and remain available after being marked read");

    const parallel = await Promise.all([login(eligible.user), login(eligible.user)]);
    assert(parallel.every(response => response.status === 200));
    assert.equal(deliveries.length, 4);
    assert.equal((await warnings(eligible.user)).length, 4);
    console.log("PASS concurrent successful logins each send exactly one warning");

    const before = deliveries.length;
    assert.equal((await login(eligible.user, "WrongPassword123!")).status, 401);
    assert.equal((await request(app).post("/api/auth/login").send({ email: eligible.user.email })).status, 400);
    assert.equal((await request(app).post("/api/auth/login").send({ email: eligible.user.email, password, role: "ADMINISTRATOR" })).status, 400);
    assert.equal((await login({ email: "missing@student.guc.edu.eg" })).status, 401);
    for (const options of [
      { type: "NORMAL" }, { grades: ["F"] }, { grades: ["A", "F"] },
      { standing: "GOOD_ACADEMIC_STANDING" }, { enrollmentStatus: "INACTIVE" },
    ]) {
      const other = await student(options);
      assert.equal((await login(other.user)).status, 200);
      assert.equal((await warnings(other.user)).length, 0);
    }
    const staff = await User.create({ username: "staff", fullName: "Advisor", email: "staff@guc.edu.eg", passwordHash, role: "ADVISOR" });
    const staffLogin = await login(staff);
    assert.equal(staffLogin.status, 200);
    assert.equal(staffLogin.body.probationWarning, undefined);
    const otherList = await request(app).get("/api/notifications").set("Authorization", `Bearer ${staffLogin.body.token}`);
    assert.equal(otherList.body.notifications.length, 0);
    assert.equal((await request(app).patch(`/api/notifications/${savedId}/read`).set("Authorization", `Bearer ${staffLogin.body.token}`)).status, 404);
    await User.updateOne({ _id: eligible.user._id }, { $set: { accountStatus: "INACTIVE" } }, { runValidators: true });
    assert.equal((await login(eligible.user)).status, 403);
    await User.updateOne({ _id: eligible.user._id }, { $set: { accountStatus: "ACTIVE" } }, { runValidators: true });
    assert.equal(deliveries.length, before);
    console.log("PASS invalid/failed logins, staff, normal students, inactive accounts/enrollment and ineligible history do not send");

    failEmail = true;
    const confirmationsBefore = await Notification.countDocuments({ type: "PROBATION_WARNING_EMAIL_SENT" });
    const terminalCopies = [];
    const originalLog = console.log;
    let failedLogin;
    try {
      console.log = (label, copy) => terminalCopies.push({ label, copy });
      failedLogin = await login(eligible.user);
    } finally {
      console.log = originalLog;
    }
    assert.equal(failedLogin.status, 200);
    assert.equal(failedLogin.body.probationWarning, undefined);
    assert.equal(await Notification.countDocuments({ type: "PROBATION_WARNING_EMAIL_SENT" }), confirmationsBefore);
    const failed = (await warnings(eligible.user)).find(item => item.emailDeliveryStatus === "FAILED");
    assert(failed);
    const expectedCopy = {
      label: "Academic probation warning (server copy)",
      copy: { warningId: String(failed._id), recipient: eligible.user.email, message: failed.message },
    };
    assert.deepEqual(terminalCopies, [expectedCopy]);
    failEmail = false;

    delete process.env.PROBATION_WARNING_EMAIL_ENABLED;
    const pausedLogin = await login(eligible.user);
    assert.equal(pausedLogin.status, 200);
    const pausedWarning = pausedLogin.body.probationWarning;
    assert.match(pausedWarning.message, /two consecutive semesters/);
    assert.doesNotMatch(pausedWarning.message, /check your inbox/);
    const pausedList = await request(app).get("/api/notifications")
      .set("Authorization", `Bearer ${pausedLogin.body.token}`);
    assert.equal(pausedList.status, 200);
    assert.equal(pausedList.body.notifications.find(item => item._id === pausedWarning.id).type, "PROBATION_WARNING");
    const savedWarning = await Notification.findById(pausedWarning.id);
    assert.deepEqual([...savedWarning.channels], ["IN_APP"]);
    assert.equal(savedWarning.emailDeliveryStatus, "NOT_REQUIRED");
    assert.equal((await warnings(eligible.user)).length, 5);
    assert.equal((await login(eligible.user, "WrongPassword123!")).status, 401);
    assert.equal(await Notification.countDocuments({ type: "PROBATION_WARNING" }), 1);
    await sendDueProbationWarnings({ now: new Date(Date.now() + 2 * 3600000) });
    assert.equal(deliveries.length, before);
    assert.equal((await Notification.findById(failed._id)).emailDeliveryStatus, "FAILED");
    console.log("PASS paused email preserves the login warning and skips new email and scheduled retries");
    process.env.PROBATION_WARNING_EMAIL_ENABLED = "true";

    terminalCopies.length = 0;
    await sendDueProbationWarnings({
      now: new Date(Date.now() + 2 * 3600000),
      emailSender: emailService.sendProbationWarningEmail,
      logger: { log: (label, copy) => terminalCopies.push({ label, copy }), error: console.error },
    });
    assert(terminalCopies.some(({ copy }) => copy.warningId === expectedCopy.copy.warningId));
    assert.deepEqual(terminalCopies.find(({ copy }) => copy.warningId === expectedCopy.copy.warningId), expectedCopy);
    assert(deliveries.some(({ email, message }) => email === expectedCopy.copy.recipient && message === expectedCopy.copy.message));
    const retried = await Notification.findById(failed._id).select("+emailDeliveryAttempts").lean();
    assert.equal(retried.emailDeliveryStatus, "SENT");
    assert.equal(retried.emailDeliveryAttempts, 2);
    assert(await Notification.exists({ dedupeKey: `PROBATION_WARNING_EMAIL_SENT|Email:${failed._id}`, channels: "IN_APP" }));
    const count = deliveries.length;
    await sendDueProbationWarnings({ now: new Date(Date.now() + 3 * 3600000), emailSender: emailService.sendProbationWarningEmail });
    assert.equal(deliveries.length, count);
    console.log("PASS mail failure preserves login, durable retry succeeds, scheduled warnings remain deduplicated");

    process.env.EMAIL_MODE = "console";
    await assert.rejects(configuredEmailSender(eligible.user.email, failed.message), /disabled in console mode/);
    console.log("PASS terminal copies match the email on failure and retry, and console mode cannot confirm delivery");

    const summer = await term("SUMMER", "2021-07-01", "2021-09-01");
    await AcademicRecord.create({ student: eligible.profile._id, course: courses[1]._id, academicTerm: summer._id, status: "FAILED", grade: "F", creditHours: 2 });
    assert.equal((await login(eligible.user)).status, 200);
    assert.equal(deliveries.length, count + 1);
    await AcademicRecord.updateMany({ student: eligible.profile._id }, { $set: { grade: "A", status: "COMPLETED" } }, { runValidators: true });
    assert.equal((await login(eligible.user)).status, 200);
    assert.equal(deliveries.length, count + 1);
    console.log("PASS ongoing probation beyond two terms warns; recovered academic history stops warnings");
  } finally {
    await mongoose.disconnect();
    await db.stop();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
