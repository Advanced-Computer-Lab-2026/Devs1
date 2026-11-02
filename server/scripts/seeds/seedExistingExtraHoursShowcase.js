// Additive extra-hours showcase cases for the pre-existing devs1 accounts.
// Run from server: node scripts/seeds/seedExistingExtraHoursShowcase.js [--apply]
// Without --apply this validates the proposed fixture data without writing.
// Existing users, profiles, assignments, schedules, balances and records are never updated or deleted.
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../../.env") });

const { createHash } = require("node:crypto");
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Installment = require("../../src/models/Installment");
const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
const {
  getAdvisingStudentExtraHoursRequestHistory,
  getMyExtraHoursRequestHistory,
} = require("../../src/services/extraHoursRequestHistoryService");
const { getMyExtraHoursReceipt } = require("../../src/services/extraHoursReceiptService");

const PREFIX = "TA-EXTRA-HOURS-EXISTING-USERS-94-96-V1";
const MAIN_STUDENT_ID = "61-10007";
const COURSE_CODE = "ELCT 401";
const ACTIVE_ADVISOR_SHOWCASE = [
  { advisorEmail: "khaled.advisor@guc.edu.eg", studentId: "61-10007" },
  { advisorEmail: "sara.advisor@guc.edu.eg", studentId: "61-10003" },
  { advisorEmail: "mohamed.advisor@guc.edu.eg", studentId: "61-10007" },
  { advisorEmail: "noha.hamid@guc.edu.eg", studentId: "61-10004" },
  { advisorEmail: "ahmed.advisor@guc.edu.eg", studentId: "61-10006" },
];
const OTHER_STUDENT_CASES = [
  { studentId: "61-10005", key: "existing-probation-student-rejected", state: "REJECTED" },
  { studentId: "61-10009", key: "existing-student-awaiting-payment-choice", state: "AWAITING_PAYMENT_CHOICE" },
  { studentId: "61-10002", key: "existing-probation-student-rejected-2", state: "REJECTED" },
  { studentId: "61-10010", key: "existing-probation-student-rejected-3", state: "REJECTED" },
  { studentId: "61-10008", key: "existing-probation-student-rejected-4", state: "REJECTED" },
];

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

const loadContext = async () => {
  const now = new Date();
  const currentTerm = await getCurrentActiveAcademicTerm(now);
  if (!currentTerm) fail("No current or upcoming academic term exists.");

  const allStudentProfiles = await Student.find({ studentType: "ADVISING", enrollmentStatus: "ACTIVE" })
    .populate("user", "fullName email role accountStatus")
    .select("studentId user academicStanding")
    .lean();
  const students = allStudentProfiles.filter((student) =>
    student.user?.role === "STUDENT" && student.user.accountStatus === "ACTIVE" &&
    !student.user.email?.startsWith("ta-extra-hours-demo-")
  );
  const studentsById = new Map(students.map((student) => [student.studentId, student]));
  if (students.length < 9) fail("At least nine pre-existing active Advising Student profiles are required.");

  const advisorProfiles = await Advisor.find({ advisingSystemStatus: "ACTIVE" })
    .populate("user", "fullName email role accountStatus")
    .lean();
  const activeAdvisors = advisorProfiles.filter((advisor) =>
    advisor.user?.role === "ADVISOR" && advisor.user.accountStatus === "ACTIVE" &&
    !advisor.user.email?.startsWith("ta-extra-hours-demo-")
  );
  const advisorsByEmail = new Map(activeAdvisors.map((advisor) => [advisor.user.email.toLowerCase(), advisor]));
  const missingAdvisor = ACTIVE_ADVISOR_SHOWCASE.find((item) => !advisorsByEmail.has(item.advisorEmail));
  if (missingAdvisor) fail(`The existing active Advisor ${missingAdvisor.advisorEmail} is unavailable.`);

  const coordinators = await User.find({ role: "COORDINATOR", accountStatus: "ACTIVE" })
    .sort({ createdAt: 1, _id: 1 }).lean();
  const coordinator = coordinators.find((user) => !user.email?.startsWith("ta-extra-hours-demo-"));
  if (!coordinator) fail("An existing active Coordinator account is required.");

  const mainStudent = studentsById.get(MAIN_STUDENT_ID);
  if (!mainStudent || mainStudent.academicStanding !== "GOOD_ACADEMIC_STANDING") {
    fail(`The existing showcase student ${MAIN_STUDENT_ID} must be active and in good academic standing.`);
  }
  for (const item of OTHER_STUDENT_CASES) {
    if (!studentsById.has(item.studentId)) fail(`The existing active student ${item.studentId} is unavailable.`);
  }

  const course = await Course.findOne({ code: COURSE_CODE }).lean();
  if (!course) fail(`The existing course ${COURSE_CODE} is unavailable.`);

  const assignmentStudentIds = [...new Set([
    MAIN_STUDENT_ID,
    ...ACTIVE_ADVISOR_SHOWCASE.map((item) => item.studentId),
    ...OTHER_STUDENT_CASES.map((item) => item.studentId),
  ])].map((studentId) => studentsById.get(studentId)._id);
  const assignments = await AdvisorAssignment.find({ status: "ACTIVE", student: { $in: assignmentStudentIds } }).lean();
  const advisorById = new Map(activeAdvisors.map((advisor) => [String(advisor._id), advisor]));
  const assignmentByStudent = new Map(assignments.map((assignment) => [String(assignment.student), assignment]));
  for (const studentId of assignmentStudentIds) {
    const assignment = assignmentByStudent.get(String(studentId));
    if (!assignment || !advisorById.has(String(assignment.advisor))) {
      fail(`An existing active Advisor assignment is required for student ${students.find((student) => String(student._id) === String(studentId))?.studentId}.`);
    }
  }

  const requests = [];
  const financialRecords = [];
  const installments = [];
  const requestByKey = new Map();
  let dateIndex = 0;

  const addRequest = ({ key, student, advisor, state, statusNote }) => {
    if (!student || !advisor) fail(`Missing existing student or Advisor for ${key}.`);
    const submittedAt = addDays(now, -(20 - dateIndex++));
    const decidedAt = addDays(submittedAt, 1);
    const settledAt = addDays(submittedAt, 2);
    const isProbation = student.academicStanding === "PROBATION";
    const requestId = stableId(`request:${key}`);
    const transaction = (label) => `${PREFIX}:${student.studentId}:${key}:${label}`;
    const request = {
      _id: requestId,
      student: student._id,
      requestingAdvisor: advisor._id,
      academicTerm: currentTerm._id,
      requestedItems: [{
        course: course._id,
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
        academicStanding: student.academicStanding,
        probationStudent: isProbation,
        graduatingWithinOneYear: false,
        currentCreditHours: 28,
        resultingCreditHours: 30,
        maximumCreditHours: 31,
        eligible: !isProbation,
        reasons: isProbation ? ["PROBATION"] : [],
      },
      requestStatus: "OPEN",
      decisionStatus: "PENDING",
      settlementStatus: "NONE",
      submittedAt,
      ...((state === "WITHDRAWN") ? {
        requestStatus: "WITHDRAWN",
        withdrawnAt: decidedAt,
      } : {}),
      ...(["AWAITING_PAYMENT_CHOICE", "PAID", "DEFERRED_TO_NEXT_INSTALLMENT", "FAILED", "CANCELLED", "REFUNDED", "REJECTED"].includes(state) ? {
        decisionStatus: state === "REJECTED" ? "REJECTED" : "APPROVED",
        decisionNote: `TA DEMO SHOWCASE — synthetic ${statusNote || state.replaceAll("_", " ").toLowerCase()} record; no schedule or student balance was changed.`,
        decidedBy: coordinator._id,
        decidedAt,
      } : {}),
      ...(state === "AWAITING_PAYMENT_CHOICE" ? { settlementStatus: "AWAITING_PAYMENT_CHOICE" } : {}),
      ...(state === "PAID" ? {
        settlementStatus: "PAID", settlementIntent: "PAY_NOW", settlementOption: "WALLET",
        paymentAttempts: [{ method: "WALLET", status: "SUCCESS", transactionReference: transaction("PAID"), attemptedAt: settledAt }],
      } : {}),
      ...(state === "DEFERRED_TO_NEXT_INSTALLMENT" ? {
        settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT", settlementIntent: "NEXT_INSTALLMENT", settlementOption: "DEFERRED",
        deferredCharge: { installmentReference: transaction("INSTALLMENT"), amount: 1600, confirmedAt: settledAt, status: "OUTSTANDING" },
      } : {}),
      ...(state === "FAILED" ? {
        settlementStatus: "FAILED", settlementIntent: "PAY_NOW", settlementOption: "GATEWAY",
        paymentAttempts: [{ method: "GATEWAY", status: "FAILED", transactionReference: transaction("FAILED"), attemptedAt: settledAt }],
      } : {}),
      ...(state === "CANCELLED" ? {
        settlementStatus: "CANCELLED", settlementIntent: "PAY_NOW", settlementOption: "GATEWAY",
        paymentAttempts: [{ method: "GATEWAY", status: "CANCELLED", transactionReference: transaction("CANCELLED"), attemptedAt: settledAt }],
      } : {}),
      ...(state === "REFUNDED" ? {
        settlementStatus: "REFUNDED", settlementIntent: "PAY_NOW", settlementOption: "WALLET",
        paymentAttempts: [{ method: "WALLET", status: "SUCCESS", transactionReference: transaction("REFUNDED-CHARGE"), attemptedAt: settledAt }],
      } : {}),
      ...(state === "REJECTED" ? { settlementStatus: "NONE" } : {}),
    };
    const document = withTimestamps(request, submittedAt);
    requests.push(document);
    requestByKey.set(key, { request: document, student, advisor, submittedAt, settledAt, transaction });
    return { submittedAt, settledAt, transaction };
  };

  const mainAdvisor = advisorById.get(String(assignmentByStudent.get(String(mainStudent._id)).advisor));
  const mainStates = [
    ["main-pending-withdrawal", "PENDING"],
    ["main-withdrawn", "WITHDRAWN"],
    ["main-awaiting-choice", "AWAITING_PAYMENT_CHOICE"],
    ["main-paid", "PAID"],
    ["main-deferred", "DEFERRED_TO_NEXT_INSTALLMENT"],
    ["main-failed", "FAILED"],
    ["main-cancelled", "CANCELLED"],
    ["main-refunded", "REFUNDED"],
    ["main-rejected", "REJECTED"],
  ];
  for (const [key, state] of mainStates) {
    addRequest({ key, student: mainStudent, advisor: mainAdvisor, state });
  }

  for (const item of ACTIVE_ADVISOR_SHOWCASE) {
    if (item.advisorEmail === mainAdvisor.user.email.toLowerCase()) continue;
    const student = studentsById.get(item.studentId);
    const advisor = advisorsByEmail.get(item.advisorEmail);
    addRequest({ key: `advisor-${item.advisorEmail.split("@")[0]}-pending-withdrawal`, student, advisor, state: "PENDING" });
  }

  for (const item of OTHER_STUDENT_CASES) {
    const student = studentsById.get(item.studentId);
    const assignment = assignmentByStudent.get(String(student._id));
    const advisor = advisorById.get(String(assignment.advisor));
    addRequest({ key: item.key, student, advisor, state: item.state });
  }

  for (const [key, state] of [["main-paid", "PAID"], ["main-deferred", "DEFERRED"], ["main-failed", "FAILED"], ["main-cancelled", "CANCELLED"], ["main-refunded", "REFUNDED"]]) {
    const { request, student, transaction, settledAt } = requestByKey.get(key);
    if (state === "DEFERRED") {
      const financialId = stableId(`financial:${key}:DEFERRED_CHARGE`);
      financialRecords.push(withTimestamps({
        _id: financialId, student: student._id, extraHoursRequest: request._id,
        recordType: "DEFERRED_CHARGE", amount: 1600, settlementOption: "DEFERRED",
        deferredChargeReference: transaction("INSTALLMENT"), status: "OUTSTANDING",
        relevantDate: settledAt, createdBy: coordinator._id,
      }, settledAt));
      installments.push(withTimestamps({
        _id: stableId(`installment:${student.studentId}:deferred`),
        student: student._id, academicTerm: currentTerm._id,
        reference: transaction("INSTALLMENT"), dueDate: addDays(now, 30),
        baseAmount: 0,
        deferredCharges: [{ financialRecord: financialId, extraHoursRequest: request._id, amount: 1600, addedAt: settledAt }],
        deferredChargeTotal: 1600, totalAmount: 1600,
      }, now));
      continue;
    }

    const recordType = "CHARGE";
    const reference = transaction(state === "REFUNDED" ? "REFUNDED-CHARGE" : state);
    const chargeRecordId = stableId(`financial:${key}:${recordType}`);
    financialRecords.push(withTimestamps({
      _id: chargeRecordId,
      student: student._id, extraHoursRequest: request._id, recordType,
      amount: 1600,
      settlementOption: state === "PAID" || state === "REFUNDED" ? "WALLET" : "GATEWAY",
      transactionReference: reference,
      status: state === "REFUNDED" ? "REFUNDED" : state,
      relevantDate: settledAt, createdBy: coordinator._id,
    }, settledAt));
    if (state === "REFUNDED") {
      financialRecords.push(withTimestamps({
        _id: stableId(`financial:${key}:REFUND`),
        student: student._id, extraHoursRequest: request._id, recordType: "REFUND",
        amount: 1600, settlementOption: "WALLET", transactionReference: transaction("REFUND"),
        status: "REFUNDED", relevantDate: settledAt, createdBy: coordinator._id,
        reversedFrom: chargeRecordId,
        reversalReason: "TA demo showcase fixture; no wallet balance was changed.",
      }, settledAt));
    }
  }

  const fixtureDocs = [
    ...requests.map((document) => [ExtraHoursRequest, document, (saved) =>
      String(saved.student) === String(document.student) &&
      String(saved.requestingAdvisor) === String(document.requestingAdvisor) &&
      String(saved.academicTerm) === String(document.academicTerm)]),
    ...financialRecords.map((document) => [FinancialRecord, document, (saved) =>
      String(saved.student) === String(document.student) &&
      String(saved.extraHoursRequest) === String(document.extraHoursRequest) &&
      saved.recordType === document.recordType &&
      (saved.transactionReference || saved.deferredChargeReference) === (document.transactionReference || document.deferredChargeReference)]),
    ...installments.map((document) => [Installment, document, (saved) =>
      String(saved.student) === String(document.student) && saved.reference === document.reference]),
  ];

  return {
    now, currentTerm, students, studentsById, activeAdvisors, advisorsByEmail,
    coordinator, mainStudent, mainAdvisor, requests, requestByKey, financialRecords,
    installments, fixtureDocs,
  };
};

const assertNoCollision = async (Model, document, label) => {
  const saved = await Model.findById(document._id).select("_id").lean();
  if (saved) return;
  if (Model === Installment) {
    const byReference = await Installment.findOne({ reference: document.reference }).select("_id").lean();
    if (byReference) fail(`${label} reference is already used by another record; existing data was left unchanged.`);
  }
};

const insertOnly = async (Model, document, matches) => {
  const existing = await Model.findById(document._id).lean();
  if (existing) {
    if (!matches(existing)) fail(`Stable fixture ID collision in ${Model.modelName}; existing data was left unchanged.`);
    return false;
  }
  await Model.updateOne({ _id: document._id }, { $setOnInsert: document }, {
    upsert: true, runValidators: true, timestamps: false,
  });
  const inserted = await Model.findById(document._id).lean();
  if (!inserted || !matches(inserted)) fail(`Could not verify inserted ${Model.modelName} fixture.`);
  return true;
};

const verify = async (context, strict) => {
  const coordinatorViewer = { id: String(context.coordinator._id), role: "COORDINATOR" };
  const studentViewer = { id: String(context.mainStudent.user._id), role: "STUDENT" };
  const mainHistory = await getAdvisingStudentExtraHoursRequestHistory(coordinatorViewer, MAIN_STUDENT_ID);
  const mainStudentHistory = await getMyExtraHoursRequestHistory(studentViewer);
  const byKey = new Map([...context.requestByKey].map(([key, item]) => [key, item.request]));
  const requiredStates = ["AWAITING_PAYMENT_CHOICE", "PAID", "DEFERRED_TO_NEXT_INSTALLMENT", "FAILED", "CANCELLED", "REFUNDED"];
  const requiredHistory = [
    ...requiredStates,
    "NONE",
  ];
  const missing = requiredHistory.filter((status) => !mainHistory.some((item) => item.settlement.status === status));
  const missingFromStudentView = requiredHistory.filter((status) => !mainStudentHistory.some((item) => item.settlement.status === status));
  if (missing.length || missingFromStudentView.length) {
    fail(`The existing showcase history is missing states. Coordinator view: ${missing.join(", ") || "none"}; Student view: ${missingFromStudentView.join(", ") || "none"}.`);
  }
  for (const student of context.students) {
    const rows = await getAdvisingStudentExtraHoursRequestHistory(coordinatorViewer, student.studentId);
    if (!rows.length) fail(`Existing student ${student.studentId} has no extra-hours history available to demonstrate.`);
    const personalHistory = await getMyExtraHoursRequestHistory({ id: String(student.user._id), role: "STUDENT" });
    if (!personalHistory.length) fail(`Existing student ${student.studentId} cannot read their own extra-hours history.`);
  }
  const advisorWithdrawals = [];
  for (const item of ACTIVE_ADVISOR_SHOWCASE) {
    const advisor = context.advisorsByEmail.get(item.advisorEmail);
    const rows = await getAdvisingStudentExtraHoursRequestHistory({ id: String(advisor.user._id), role: "ADVISOR" }, item.studentId);
    const request = rows.find((row) => row.canWithdraw);
    if (strict && !request) fail(`Existing Advisor ${item.advisorEmail} has no withdrawable request for student ${item.studentId}.`);
    advisorWithdrawals.push({ advisor: item.advisorEmail, studentId: item.studentId, canWithdraw: Boolean(request) });
  }

  let paidReceipt = null;
  let deferredConfirmation = null;
  try {
    paidReceipt = await getMyExtraHoursReceipt(studentViewer, String(byKey.get("main-paid")._id));
    deferredConfirmation = await getMyExtraHoursReceipt(studentViewer, String(byKey.get("main-deferred")._id));
  } catch (error) {
    if (strict) throw error;
  }
  if (strict && (paidReceipt?.documentType !== "PAYMENT_RECEIPT" || !paidReceipt.paymentMethod || !paidReceipt.transactionReference)) {
    fail("The existing student's synthetic paid receipt is missing its method or transaction reference.");
  }
  if (strict && (deferredConfirmation?.documentType !== "DEFERRED_PAYMENT_CONFIRMATION" ||
      !deferredConfirmation.installment?.reference || !deferredConfirmation.amountDue ||
      !deferredConfirmation.confirmedAt || !deferredConfirmation.installment.dueDate)) {
    fail("The existing student's synthetic deferred confirmation is missing its linked installment details.");
  }

  return {
    existingActiveStudents: context.students.length,
    existingActiveAdvisors: context.activeAdvisors.length,
    existingCoordinator: context.coordinator.email,
    mainStudentId: MAIN_STUDENT_ID,
    mainStudentHistoryCount: mainHistory.length,
    mainStudentOwnHistoryCount: mainStudentHistory.length,
    requestStatesPresent: requiredStates,
    advisorWithdrawalControls: advisorWithdrawals,
    paidReceiptType: paidReceipt?.documentType || "preserved tester changes; not revalidated",
    deferredConfirmationType: deferredConfirmation?.documentType || "preserved tester changes; not revalidated",
  };
};

const run = async () => {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--apply") || args.length > 1) {
    fail("Usage: node scripts/seeds/seedExistingExtraHoursShowcase.js [--apply]");
  }
  if (!process.env.MONGODB_URI) fail("Set MONGODB_URI in server/.env.");
  if (process.env.NODE_ENV === "production") fail("Refusing to seed when NODE_ENV=production.");
  const parsed = new URL(process.env.MONGODB_URI);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (databaseName !== "devs1") fail(`Refusing database ${databaseName || "(default)"}; this showcase is scoped to devs1.`);

  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 12000, autoIndex: false, autoCreate: false,
  });
  const context = await loadContext();
  for (const [Model, document] of context.fixtureDocs) await assertNoCollision(Model, document, `${Model.modelName} fixture`);
  for (const [Model, document] of context.fixtureDocs) await new Model(document).validate();

  if (!args.includes("--apply")) {
    console.log(JSON.stringify({
      mode: "dry-run", database: databaseName,
      existingActiveStudents: context.students.map((student) => student.studentId),
      existingActiveAdvisors: context.activeAdvisors.map((advisor) => advisor.user.email),
      existingCoordinator: context.coordinator.email,
      showcaseStudent: MAIN_STUDENT_ID,
      validatedRequests: context.requests.length,
      validatedFinancialRecords: context.financialRecords.length,
      validatedInstallments: context.installments.length,
      validatedDocuments: context.fixtureDocs.length,
      writesPerformed: 0,
    }, null, 2));
    return;
  }

  let inserted = 0;
  for (const [Model, document, matches] of context.fixtureDocs) {
    if (await insertOnly(Model, document, matches)) inserted += 1;
  }
  const verified = await verify(context, inserted > 0);
  console.log(JSON.stringify({
    mode: "applied", database: databaseName,
    existingUsersChanged: 0,
    existingSchedulesChanged: 0,
    existingBalancesChanged: 0,
    insertedDocuments: inserted,
    verified,
  }, null, 2));
};

run().catch((error) => {
  console.error(`Existing-user extra-hours showcase failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  if (mongoose.connection.readyState) await mongoose.disconnect();
});
