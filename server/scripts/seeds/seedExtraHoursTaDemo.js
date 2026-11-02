// Additive TA demo fixtures for extra-hours requirements 94-96.
// Run from server: node scripts/seeds/seedExtraHoursTaDemo.js [--apply]
// Without --apply this validates the proposed fixtures without writing.
// It only runs against the devs1 database and never updates or deletes existing data.
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../../.env") });

const { createHash } = require("node:crypto");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Schedule = require("../../src/models/Schedule");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Installment = require("../../src/models/Installment");
const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
const { getEligibleAdvisingCourses } = require("../../src/services/advisingStudentService");
const { calculateGpa } = require("../../src/services/gpaService");
const { getAdvisingStudentExtraHoursRequestHistory } = require("../../src/services/extraHoursRequestHistoryService");
const { getMyExtraHoursReceipt } = require("../../src/services/extraHoursReceiptService");

const PREFIX = "TA-EXTRA-HOURS-94-96-DEMO-V1";
const STUDENT_ID = "99-94960";
const DEMO_PASSWORD = "Test1234!";
const DEMO_USERS = {
  student: {
    username: "ta-extra-hours-demo-student",
    email: "ta-extra-hours-demo-student@student.guc.edu.eg",
    fullName: "TA Demo Student",
    role: "STUDENT",
  },
  advisor: {
    username: "ta-extra-hours-demo-advisor",
    email: "ta-extra-hours-demo-advisor@guc.edu.eg",
    fullName: "TA Demo Advisor",
    role: "ADVISOR",
  },
  coordinator: {
    username: "ta-extra-hours-demo-coordinator",
    email: "ta-extra-hours-demo-coordinator@guc.edu.eg",
    fullName: "TA Demo Coordinator",
    role: "COORDINATOR",
  },
};
const SCHEDULE_COURSE_CODES = ["CSEN 703", "CSEN 502", "CSEN 503", "CSEN 701", "CSEN 702"];
const REQUEST_COURSE_CODE = "ELCT 401";
const PREREQUISITE_CODES = ["CSEN 202", "CSEN 301", "CSEN 601", "ELCT 301"];

const stableId = (key) => new mongoose.Types.ObjectId(
  createHash("sha256").update(`${PREFIX}:${key}`).digest("hex").slice(0, 24)
);
const addDays = (value, days) => new Date(new Date(value).getTime() + days * 86400000);
const withTimestamps = (document, date = new Date()) => ({
  ...document,
  createdAt: document.createdAt || date,
  updatedAt: document.updatedAt || date,
});
const fail = (message) => { throw new Error(message); };

const loadFixtureContext = async () => {
  const now = new Date();
  const currentTerm = await getCurrentActiveAcademicTerm(now);
  const priorTerm = await AcademicTerm.findOne({ termEndDate: { $lt: now } })
    .sort({ termEndDate: -1, _id: -1 }).lean();
  if (!currentTerm) fail("No current or upcoming academic term exists.");
  if (!priorTerm) fail("A completed academic term is required for the historical demo requests.");

  const sourceStudent = await Student.findOne({ studentId: "61-10001", studentType: "ADVISING" }).lean();
  if (!sourceStudent) fail("The advising transcript source student 61-10001 is missing.");

  const completedRecords = await AcademicRecord.find({ student: sourceStudent._id, status: "COMPLETED" })
    .populate("course", "code")
    .populate("academicTerm", "academicYear season termEndDate")
    .sort({ "academicTerm.termEndDate": -1, _id: -1 }).lean();
  const prerequisiteRecords = PREREQUISITE_CODES.map((code) =>
    completedRecords.find((record) => record.course?.code === code)
  );
  if (prerequisiteRecords.some((record) => !record || !record.academicTerm)) {
    fail(`Completed prerequisite records are required for ${PREREQUISITE_CODES.join(", ")}.`);
  }
  const demoGpa = calculateGpa(prerequisiteRecords.map((record) => ({
    courseKey: String(record.course._id),
    grade: record.grade,
    creditHours: record.creditHours,
    academicYear: record.academicTerm.academicYear,
    season: record.academicTerm.season,
    attemptType: record.attemptType || "REGULAR",
  })));
  if (demoGpa === null || demoGpa >= 3.7) fail(`Prerequisite grades produce a probation GPA (${demoGpa}).`);

  const courseCodes = [...SCHEDULE_COURSE_CODES, REQUEST_COURSE_CODE];
  const offerings = await CourseOffering.find({
    academicTerm: currentTerm._id,
    publicationStatus: "PUBLISHED",
  }).populate("course").lean();
  const offeringByCode = new Map(offerings.filter((offering) => offering.course)
    .map((offering) => [offering.course.code, offering]));
  const selectedOfferings = courseCodes.map((code) => offeringByCode.get(code));
  if (selectedOfferings.some((offering) => !offering)) {
    const missing = courseCodes.filter((code) => !offeringByCode.has(code));
    fail(`Published current-term offerings are missing for: ${missing.join(", ")}.`);
  }
  for (const offering of selectedOfferings) {
    const { course } = offering;
    const eligible = (offering.eligibleGroups || []).some((group) => group.major === "CS" && group.semester <= 7);
    if (!course.majors?.includes("CS") || !eligible || !offering.groups?.length || !offering.instructors?.length) {
      fail(`${course.code} is not a complete, published CS offering for semester 7 in the current term.`);
    }
  }
  const requestOffering = offeringByCode.get(REQUEST_COURSE_CODE);
  if (requestOffering.course.creditHours !== 6 || requestOffering.course.prerequisites?.length !== 1) {
    fail(`${REQUEST_COURSE_CODE} no longer matches the demo's six-hour prerequisite-backed course setup.`);
  }

  const baseDate = addDays(priorTerm.termEndDate, -18);
  const submittedAtFor = (index) => addDays(baseDate, index * 2);
  const studentUserId = stableId("user:student");
  const advisorUserId = stableId("user:advisor");
  const coordinatorUserId = stableId("user:coordinator");
  const studentDocId = stableId("student");
  const advisorDocId = stableId("advisor");
  const advisorAssignmentId = stableId("advisor-assignment");
  const currentOfferingsByCode = new Map(selectedOfferings.map((offering) => [offering.course.code, offering]));
  const requestOfferingCourse = requestOffering.course;
  const fixtureAccounts = {};

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const [roleKey, values] of Object.entries(DEMO_USERS)) {
    fixtureAccounts[roleKey] = withTimestamps({
      _id: roleKey === "student" ? studentUserId
        : roleKey === "advisor" ? advisorUserId : coordinatorUserId,
      ...values,
      accountStatus: "ACTIVE",
      passwordHash,
    }, now);
  }

  const student = withTimestamps({
    _id: studentDocId,
    user: studentUserId,
    studentId: STUDENT_ID,
    studentType: "ADVISING",
    faculty: "MET",
    major: "CS",
    gpa: demoGpa,
    currentSemester: 7,
    academicStanding: "GOOD_ACADEMIC_STANDING",
    enrollmentStatus: "ACTIVE",
    walletBalance: 0,
    studyGroup: "TA-DEMO-CS-7",
    advisingReasons: [],
  }, now);
  const advisor = withTimestamps({
    _id: advisorDocId,
    user: advisorUserId,
    advisingSystemStatus: "ACTIVE",
    addedAt: now,
    addedBy: coordinatorUserId,
  }, now);
  const assignment = withTimestamps({
    _id: advisorAssignmentId,
    student: studentDocId,
    advisor: advisorDocId,
    status: "ACTIVE",
    assignedAt: now,
    assignedBy: coordinatorUserId,
  }, now);

  const prerequisiteDocs = prerequisiteRecords.map((record) => withTimestamps({
    _id: stableId(`academic-record:prerequisite:${record.course.code}`),
    student: studentDocId,
    course: record.course._id,
    academicTerm: record.academicTerm._id,
    status: "COMPLETED",
    grade: record.grade,
    creditHours: record.creditHours,
    attemptType: record.attemptType || "REGULAR",
  }, now));
  const scheduleEntries = SCHEDULE_COURSE_CODES.map((code) => {
    const offering = currentOfferingsByCode.get(code);
    return {
      course: offering.course._id,
      courseOffering: offering._id,
      creditHours: offering.course.creditHours,
      isMandatory: false,
      addedThroughExtraHours: false,
    };
  });
  const registeredCreditHours = scheduleEntries.reduce((total, entry) => total + entry.creditHours, 0);
  if (registeredCreditHours !== 24) fail(`The demo draft must total 24 credits; it currently totals ${registeredCreditHours}.`);

  const currentTermRecords = SCHEDULE_COURSE_CODES.map((code) => {
    const offering = currentOfferingsByCode.get(code);
    return withTimestamps({
      _id: stableId(`academic-record:current:${code}`),
      student: studentDocId,
      course: offering.course._id,
      academicTerm: currentTerm._id,
      status: "CURRENT",
      creditHours: offering.course.creditHours,
      attemptType: "REGULAR",
    }, now);
  });
  const schedule = withTimestamps({
    _id: stableId("schedule:current-term"),
    student: studentDocId,
    academicTerm: currentTerm._id,
    scheduleType: "ADVISING",
    status: "DRAFT",
    entries: scheduleEntries,
    registeredCreditHours,
    version: 1,
    lastUpdatedBy: advisorUserId,
  }, now);

  const historyBase = {
    student: studentDocId,
    requestingAdvisor: advisorDocId,
    academicTerm: priorTerm._id,
    requestedItems: [{
      course: requestOfferingCourse._id,
      requestedHours: 2,
      pricingCategory: "NEW_COURSE",
      pricePerHour: 800,
      subtotal: 1600,
    }],
    totalRequestedHours: 2,
    standardCreditHourAllowance: 28,
    bachelorProjectCompanion: false,
    totalAllowedCreditHours: 30,
    totalCost: 1600,
    eligibilitySnapshot: {
      academicStanding: "GOOD_ACADEMIC_STANDING",
      probationStudent: false,
      graduatingWithinOneYear: false,
      currentCreditHours: 24,
      resultingCreditHours: 30,
      maximumCreditHours: 31,
      eligible: true,
      reasons: [],
    },
    requestStatus: "OPEN",
  };

  const makeRequest = (key, index, fields) => {
    const submittedAt = submittedAtFor(index);
    const decidedAt = addDays(submittedAt, 1);
    return withTimestamps({
      _id: stableId(`request:${key}`),
      ...historyBase,
      submittedAt,
      ...fields({ submittedAt, decidedAt, settledAt: addDays(submittedAt, 2) }),
    }, submittedAt);
  };
  const requests = [
    makeRequest("pending-withdrawal", 0, () => ({
      decisionStatus: "PENDING",
      settlementStatus: "NONE",
    })),
    makeRequest("previously-withdrawn", 1, ({ submittedAt, decidedAt }) => ({
      requestStatus: "WITHDRAWN",
      withdrawnAt: decidedAt,
      decisionStatus: "PENDING",
      settlementStatus: "NONE",
    })),
    makeRequest("awaiting-payment-choice", 2, ({ decidedAt }) => ({
      decisionStatus: "APPROVED",
      decisionNote: `${PREFIX}: Coordinator approved; awaiting the student's payment choice.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "AWAITING_PAYMENT_CHOICE",
    })),
    makeRequest("paid", 3, ({ decidedAt, settledAt }) => ({
      decisionStatus: "APPROVED",
      decisionNote: `${PREFIX}: Coordinator approved the request.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "PAID",
      settlementIntent: "PAY_NOW",
      settlementOption: "WALLET",
      paymentAttempts: [{ method: "WALLET", status: "SUCCESS", transactionReference: `${PREFIX}:PAID`, attemptedAt: settledAt }],
    })),
    makeRequest("deferred", 4, ({ decidedAt, settledAt }) => ({
      decisionStatus: "APPROVED",
      decisionNote: `${PREFIX}: Coordinator approved the request.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT",
      settlementIntent: "NEXT_INSTALLMENT",
      settlementOption: "DEFERRED",
      deferredCharge: {
        installmentReference: `${PREFIX}:INSTALLMENT`,
        amount: 1600,
        confirmedAt: settledAt,
        status: "OUTSTANDING",
      },
    })),
    makeRequest("failed", 5, ({ decidedAt, settledAt }) => ({
      decisionStatus: "APPROVED",
      decisionNote: `${PREFIX}: Coordinator approved the request.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "FAILED",
      settlementIntent: "PAY_NOW",
      settlementOption: "GATEWAY",
      paymentAttempts: [{ method: "GATEWAY", status: "FAILED", transactionReference: `${PREFIX}:FAILED`, attemptedAt: settledAt }],
    })),
    makeRequest("cancelled", 6, ({ decidedAt, settledAt }) => ({
      decisionStatus: "APPROVED",
      decisionNote: `${PREFIX}: Coordinator approved the request.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "CANCELLED",
      settlementIntent: "PAY_NOW",
      settlementOption: "GATEWAY",
      paymentAttempts: [{ method: "GATEWAY", status: "CANCELLED", transactionReference: `${PREFIX}:CANCELLED`, attemptedAt: settledAt }],
    })),
    makeRequest("refunded", 7, ({ decidedAt, settledAt }) => ({
      decisionStatus: "APPROVED",
      decisionNote: `${PREFIX}: Coordinator approved the request.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "REFUNDED",
      settlementIntent: "PAY_NOW",
      settlementOption: "WALLET",
      paymentAttempts: [{ method: "WALLET", status: "SUCCESS", transactionReference: `${PREFIX}:REFUNDED-CHARGE`, attemptedAt: settledAt }],
    })),
    makeRequest("rejected", 8, ({ decidedAt }) => ({
      decisionStatus: "REJECTED",
      decisionNote: `${PREFIX}: Coordinator rejected the request with a recorded explanation.`,
      decidedBy: coordinatorUserId,
      decidedAt,
      settlementStatus: "NONE",
    })),
  ];

  const requestByKey = new Map(requests.map((request, index) => [
    ["pending-withdrawal", "previously-withdrawn", "awaiting-payment-choice", "paid", "deferred", "failed", "cancelled", "refunded", "rejected"][index],
    request,
  ]));
  const recordDate = (key) => addDays(requestByKey.get(key).submittedAt, 2);
  const financialRecords = [
    {
      key: "paid",
      recordType: "CHARGE",
      status: "PAID",
      settlementOption: "WALLET",
      transactionReference: `${PREFIX}:PAID`,
    },
    {
      key: "deferred",
      recordType: "DEFERRED_CHARGE",
      status: "OUTSTANDING",
      settlementOption: "DEFERRED",
      deferredChargeReference: `${PREFIX}:INSTALLMENT`,
    },
    {
      key: "failed",
      recordType: "CHARGE",
      status: "FAILED",
      settlementOption: "GATEWAY",
      transactionReference: `${PREFIX}:FAILED`,
    },
    {
      key: "cancelled",
      recordType: "CHARGE",
      status: "CANCELLED",
      settlementOption: "GATEWAY",
      transactionReference: `${PREFIX}:CANCELLED`,
    },
    {
      key: "refunded",
      recordType: "CHARGE",
      status: "PAID",
      settlementOption: "WALLET",
      transactionReference: `${PREFIX}:REFUNDED-CHARGE`,
    },
    {
      key: "refunded",
      recordType: "REFUND",
      status: "REFUNDED",
      settlementOption: "WALLET",
      transactionReference: `${PREFIX}:REFUNDED-ADJUSTMENT`,
    },
  ].map((item, index) => {
    const request = requestByKey.get(item.key);
    return withTimestamps({
      _id: stableId(`financial-record:${item.key}:${item.recordType}`),
      student: studentDocId,
      extraHoursRequest: request._id,
      recordType: item.recordType,
      amount: 1600,
      settlementOption: item.settlementOption,
      status: item.status,
      relevantDate: recordDate(item.key),
      createdBy: item.recordType === "REFUND" ? coordinatorUserId : studentUserId,
      ...(item.transactionReference ? { transactionReference: item.transactionReference } : {}),
      ...(item.deferredChargeReference ? { deferredChargeReference: item.deferredChargeReference } : {}),
    }, recordDate(item.key));
  });

  const installment = withTimestamps({
    _id: stableId("installment:deferred"),
    student: studentDocId,
    academicTerm: currentTerm._id,
    reference: `${PREFIX}:INSTALLMENT`,
    dueDate: addDays(now, 30),
    baseAmount: 0,
    deferredCharges: [{
      financialRecord: stableId("financial-record:deferred:DEFERRED_CHARGE"),
      extraHoursRequest: requestByKey.get("deferred")._id,
      amount: 1600,
      addedAt: recordDate("deferred"),
    }],
    deferredChargeTotal: 1600,
    totalAmount: 1600,
  }, now);

  const fixtureDocs = [
    ...Object.values(fixtureAccounts).map((document) => [User, document, (saved) =>
      String(saved._id) === String(document._id) && saved.username === document.username && saved.email === document.email && saved.role === document.role && saved.accountStatus === "ACTIVE"]),
    [Student, student, (saved) => String(saved.user) === String(student.user) && saved.studentId === STUDENT_ID && saved.studentType === "ADVISING"],
    [Advisor, advisor, (saved) => String(saved.user) === String(advisor.user) && saved.advisingSystemStatus === "ACTIVE"],
    [AdvisorAssignment, assignment, (saved) => String(saved.student) === String(assignment.student) && String(saved.advisor) === String(assignment.advisor) && saved.status === "ACTIVE"],
    ...prerequisiteDocs.map((document) => [AcademicRecord, document, (saved) => String(saved.student) === String(studentDocId) && String(saved.course) === String(document.course) && saved.status === "COMPLETED"]),
    ...currentTermRecords.map((document) => [AcademicRecord, document, (saved) => String(saved.student) === String(studentDocId) && String(saved.course) === String(document.course) && saved.status === "CURRENT"]),
    [Schedule, schedule, (saved) => String(saved.student) === String(studentDocId) && String(saved.academicTerm) === String(currentTerm._id) && saved.scheduleType === "ADVISING"],
    ...requests.map((document) => [ExtraHoursRequest, document, (saved) => String(saved.student) === String(studentDocId) && String(saved.requestingAdvisor) === String(advisorDocId) && String(saved.academicTerm) === String(priorTerm._id)]),
    ...financialRecords.map((document) => [FinancialRecord, document, (saved) => String(saved.student) === String(studentDocId) && String(saved.extraHoursRequest) === String(document.extraHoursRequest) && (saved.transactionReference || saved.deferredChargeReference) === (document.transactionReference || document.deferredChargeReference)]),
    [Installment, installment, (saved) => String(saved.student) === String(studentDocId) && saved.reference === installment.reference],
  ];

  return {
    currentTerm,
    priorTerm,
    fixtureAccounts,
    student,
    advisor,
    assignment,
    prerequisiteDocs,
    currentTermRecords,
    schedule,
    requests,
    requestByKey,
    financialRecords,
    installment,
    fixtureDocs,
    now,
  };
};

const assertNoUniqueCollision = async (Model, query, expectedId, label) => {
  const existing = await Model.findOne(query).select("_id").lean();
  if (existing && String(existing._id) !== String(expectedId)) {
    fail(`${label} is already used by another record; no fixture data was written.`);
  }
};

const insertOnly = async (Model, document, matches) => {
  const existing = await Model.findById(document._id).lean();
  if (existing) {
    if (!matches(existing)) fail(`Stable fixture ID collision in ${Model.modelName}; existing data was left unchanged.`);
    return false;
  }
  await Model.updateOne({ _id: document._id }, { $setOnInsert: document }, {
    upsert: true,
    runValidators: true,
    timestamps: false,
  });
  const inserted = await Model.findById(document._id).lean();
  if (!inserted || !matches(inserted)) fail(`Could not verify inserted ${Model.modelName} fixture.`);
  return true;
};

const verifyFixture = async (context, { strict = true } = {}) => {
  const advisorViewer = { id: String(context.fixtureAccounts.advisor._id), role: "ADVISOR" };
  const coordinatorViewer = { id: String(context.fixtureAccounts.coordinator._id), role: "COORDINATOR" };
  const studentViewer = { id: String(context.fixtureAccounts.student._id), role: "STUDENT" };
  const eligible = await getEligibleAdvisingCourses(advisorViewer, STUDENT_ID, String(context.currentTerm._id));
  const requestOption = eligible.extraHours.options.find((course) => course.code === REQUEST_COURSE_CODE);
  if (!eligible.selection.canAddCourses || !eligible.extraHours.canRequest || !requestOption ||
      eligible.selection.draft?.registeredCreditHours !== 24 || requestOption.creditHours !== 6) {
    fail("The demo student does not expose the expected live Submit extra-hours request option.");
  }

  const advisorHistory = await getAdvisingStudentExtraHoursRequestHistory(advisorViewer, STUDENT_ID);
  const coordinatorHistory = await getAdvisingStudentExtraHoursRequestHistory(coordinatorViewer, STUDENT_ID);
  const pending = advisorHistory.find((item) => item.requestId === String(context.requestByKey.get("pending-withdrawal")._id));
  const awaiting = coordinatorHistory.find((item) => item.requestId === String(context.requestByKey.get("awaiting-payment-choice")._id));
  const rejected = coordinatorHistory.find((item) => item.requestId === String(context.requestByKey.get("rejected")._id));
  const approvedStatuses = ["PAID", "DEFERRED_TO_NEXT_INSTALLMENT", "FAILED", "CANCELLED", "REFUNDED"];
  const hasAllApprovedStates = approvedStatuses.every((status) => coordinatorHistory.some((item) => item.settlement.status === status));
  if (!awaiting?.decision.coordinator || awaiting.decision.coordinator !== DEMO_USERS.coordinator.fullName ||
      !rejected?.decision.coordinator || (strict && (!pending?.canWithdraw || !hasAllApprovedStates))) {
    fail("Coordinator decision history or the pending Advisor withdrawal control did not verify.");
  }
  const blocked = advisorHistory.filter((item) => item.decision.status === "APPROVED" || item.decision.status === "REJECTED");
  if (blocked.some((item) => item.canWithdraw)) fail("An approved or rejected fixture incorrectly exposes Advisor withdrawal.");

  let paid = null;
  let deferred = null;
  try {
    paid = await getMyExtraHoursReceipt(studentViewer, String(context.requestByKey.get("paid")._id));
    deferred = await getMyExtraHoursReceipt(studentViewer, String(context.requestByKey.get("deferred")._id));
  } catch (error) {
    if (strict) throw error;
  }
  if (strict && (paid?.documentType !== "PAYMENT_RECEIPT" || !paid.paymentMethod || !paid.transactionReference)) {
    fail("The paid receipt is missing its payment method or transaction reference.");
  }
  if (strict && (deferred?.documentType !== "DEFERRED_PAYMENT_CONFIRMATION" || !deferred.installment?.reference ||
      !deferred.amountDue || !deferred.confirmedAt || !deferred.installment?.dueDate)) {
    fail("The deferred confirmation is missing its linked installment, amount due, confirmation date, or due date.");
  }

  return {
    liveRequestOption: requestOption.code,
    liveDraftHours: eligible.selection.draft.registeredCreditHours,
    liveRequestHoursIfSelected: requestOption.creditHours - (eligible.extraHours.standardCreditHourAllowance - eligible.selection.draft.registeredCreditHours),
    historyRequestCount: coordinatorHistory.length,
    pendingRequestCanWithdraw: pending?.canWithdraw || false,
    coordinatorNameOnDecision: awaiting.decision.coordinator,
    approvedStatusesPresent: approvedStatuses,
    paidReceipt: paid ? { type: paid.documentType, method: paid.paymentMethod, referencePresent: Boolean(paid.transactionReference) } : "preserved tester changes; not revalidated",
    deferredConfirmation: deferred ? { type: deferred.documentType, installment: deferred.installment?.reference, amountDue: deferred.amountDue, dueDatePresent: Boolean(deferred.installment?.dueDate) } : "preserved tester changes; not revalidated",
  };
};

const run = async () => {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--apply") || args.length > 1) {
    fail("Usage: node scripts/seeds/seedExtraHoursTaDemo.js [--apply]");
  }
  if (!process.env.MONGODB_URI) fail("Set MONGODB_URI in server/.env.");
  if (process.env.NODE_ENV === "production") fail("Refusing to seed when NODE_ENV=production.");
  const parsed = new URL(process.env.MONGODB_URI);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (databaseName !== "devs1") fail(`Refusing database ${databaseName || "(default)"}; this demo seed is scoped to devs1.`);

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 12000 });
  const context = await loadFixtureContext();

  const studentUserId = context.fixtureAccounts.student._id;
  const advisorUserId = context.fixtureAccounts.advisor._id;
  const coordinatorUserId = context.fixtureAccounts.coordinator._id;
  const studentId = context.student._id;
  const advisorId = context.advisor._id;
  await Promise.all([
    assertNoUniqueCollision(User, { username: DEMO_USERS.student.username }, studentUserId, "TA demo Student username"),
    assertNoUniqueCollision(User, { email: DEMO_USERS.student.email }, studentUserId, "TA demo Student email"),
    assertNoUniqueCollision(User, { username: DEMO_USERS.advisor.username }, advisorUserId, "TA demo Advisor username"),
    assertNoUniqueCollision(User, { email: DEMO_USERS.advisor.email }, advisorUserId, "TA demo Advisor email"),
    assertNoUniqueCollision(User, { username: DEMO_USERS.coordinator.username }, coordinatorUserId, "TA demo Coordinator username"),
    assertNoUniqueCollision(User, { email: DEMO_USERS.coordinator.email }, coordinatorUserId, "TA demo Coordinator email"),
    assertNoUniqueCollision(Student, { studentId: STUDENT_ID }, studentId, "TA demo student ID"),
    assertNoUniqueCollision(Advisor, { user: advisorUserId }, advisorId, "TA demo Advisor profile"),
    assertNoUniqueCollision(AdvisorAssignment, { student: studentId, status: "ACTIVE" }, context.assignment._id, "TA demo active Advisor assignment"),
    assertNoUniqueCollision(Schedule, { student: studentId, academicTerm: context.currentTerm._id }, context.schedule._id, "TA demo current-term schedule"),
    assertNoUniqueCollision(Installment, { reference: context.installment.reference }, context.installment._id, "TA demo installment reference"),
  ]);
  for (const [Model, document] of context.fixtureDocs) await new Model(document).validate();

  if (!args.includes("--apply")) {
    console.log(JSON.stringify({
      mode: "dry-run",
      database: databaseName,
      studentId: STUDENT_ID,
      currentTerm: `${context.currentTerm.season} ${context.currentTerm.academicYear}`,
      historyTerm: `${context.priorTerm.season} ${context.priorTerm.academicYear}`,
      users: 3,
      prerequisiteRecords: context.prerequisiteDocs.length,
      currentCourseRecords: context.currentTermRecords.length,
      draftHours: context.schedule.registeredCreditHours,
      requestStates: context.requests.length,
      financialRecords: context.financialRecords.length,
      installments: 1,
      validatedDocuments: context.fixtureDocs.length,
      writesPerformed: 0,
    }, null, 2));
    return;
  }

  let inserted = 0;
  for (const [Model, document, matches] of context.fixtureDocs) {
    if (await insertOnly(Model, document, matches)) inserted += 1;
  }
  const verified = await verifyFixture(context, { strict: inserted > 0 });
  console.log(JSON.stringify({
    mode: "applied",
    database: databaseName,
    studentId: STUDENT_ID,
    logins: Object.fromEntries(Object.entries(DEMO_USERS).map(([key, account]) => [key, account.email])),
    passwordForNewDemoAccounts: DEMO_PASSWORD,
    currentTerm: `${context.currentTerm.season} ${context.currentTerm.academicYear}`,
    historyTerm: `${context.priorTerm.season} ${context.priorTerm.academicYear}`,
    insertedDocuments: inserted,
    verified,
  }, null, 2));
};

run().catch((error) => {
  console.error(`TA demo seed failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  await mongoose.disconnect();
});
