const Advisor = require("../models/Advisor");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const Installment = require("../models/Installment");
const Student = require("../models/Student");
const User = require("../models/User");
const { getActiveAdvisingStudent } = require("./extraHoursSettlementChoiceService");
const { notifyAffectedUsers } = require("./notificationService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const settlementLabels = {
  AWAITING_PAYMENT_CHOICE: "Awaiting Payment Choice",
  PAID: "Paid",
  DEFERRED_TO_NEXT_INSTALLMENT: "Deferred to Next Installment",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};
const decisionActorLabel = (role) => ({
  COORDINATOR: "Coordinator",
  ADVISOR: "Advisor",
  ADMINISTRATOR: "Administrator",
})[role] || "Recorded";

const getStaffStudent = async (viewer, studentId) => {
  if (!["ADVISOR", "COORDINATOR"].includes(viewer?.role)) {
    throw httpError(403, "Extra-hours request history is available to advising staff only.");
  }
  const user = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!user || user.role !== viewer.role || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active advising-staff account is required.");
  }
  let advisorId = null;
  if (viewer.role === "ADVISOR") {
    const advisor = await Advisor.findOne({ user: user._id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
    if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
    advisorId = String(advisor._id);
  }
  const student = await Student.findOne({ studentId, studentType: "ADVISING" }).select("_id studentId").lean();
  if (!student) throw httpError(404, "Advising student not found.");
  return { student, advisorId };
};

const requestSettlementLabel = (request) => settlementLabels[request.settlementStatus] ||
  (request.requestStatus === "WITHDRAWN" ? "No settlement recorded"
    : request.decisionStatus === "PENDING" ? "Awaiting Coordinator Decision" : "No settlement recorded");

const recordCanProvideReceipt = (record, request) => record.recordType === "CHARGE" &&
  ["WALLET", "GATEWAY"].includes(record.settlementOption) &&
  ["PAID", "REFUNDED"].includes(record.status) && Boolean(record.transactionReference) &&
  record.amount === request.totalCost && (!request.settlementOption || record.settlementOption === request.settlementOption);

const recordCanProvideDeferredConfirmation = (record, request) => record.recordType === "DEFERRED_CHARGE" &&
  record.settlementOption === "DEFERRED" &&
  (request.totalCost == null || record.amount === request.totalCost) &&
  (request.deferredCharge?.amount == null || record.amount === request.deferredCharge.amount) &&
  (!request.deferredCharge?.installmentReference || !record.deferredChargeReference ||
    request.deferredCharge.installmentReference === record.deferredChargeReference) &&
  (Boolean(request.deferredCharge?.confirmedAt) || Boolean(request.deferredCharge?.installmentReference || record.deferredChargeReference));

const timelineFor = (request, records) => {
  const events = [];
  if (request.submittedAt) events.push({ type: "SUBMITTED", label: "Submitted to Coordinator", date: request.submittedAt });

  if (request.decisionStatus !== "PENDING" || request.decidedAt || request.decisionNote) {
    const actorRole = request.decidedBy?.role || null;
    const actorName = request.decidedBy?.fullName || null;
    const coordinatorDecision = actorRole === "COORDINATOR";
    events.push({
      type: coordinatorDecision ? "COORDINATOR_DECISION" : "RECORDED_DECISION",
      label: `${decisionActorLabel(actorRole)} decision`,
      status: request.decisionStatus,
      statusLabel: request.decisionStatus === "APPROVED" ? "Approved"
        : request.decisionStatus === "REJECTED" ? "Rejected" : "Pending",
      date: request.decidedAt || null,
      actor: actorName,
      coordinator: coordinatorDecision ? actorName : null,
      note: request.decisionNote || "",
    });
  }

  const attempts = request.paymentAttempts || [];
  for (const attempt of attempts) {
    events.push({
      type: "PAYMENT_ATTEMPT",
      label: attempt.status === "SUCCESS" ? "Payment confirmed" : `Payment ${attempt.status.toLowerCase()}`,
      status: attempt.status,
      method: attempt.method,
      date: attempt.attemptedAt || null,
    });
  }

  if (request.deferredCharge?.confirmedAt || request.deferredCharge?.installmentReference) {
    events.push({
      type: "DEFERRED_CONFIRMATION",
      label: "Deferred to Next Installment",
      status: request.deferredCharge.status || null,
      amount: request.deferredCharge.amount ?? null,
      date: request.deferredCharge.confirmedAt || null,
    });
  }

  for (const record of records) {
    if (record.recordType === "REFUND" || record.recordType === "REVERSAL") {
      events.push({
        type: "FINANCIAL_ADJUSTMENT",
        label: record.recordType === "REFUND" ? "Refund recorded" : "Deferred charge cancelled",
        status: record.status,
        amount: record.amount,
        date: record.relevantDate || null,
      });
    } else if (record.recordType === "DEFERRED_CHARGE" && !request.deferredCharge?.confirmedAt &&
        !request.deferredCharge?.installmentReference) {
      events.push({
        type: "DEFERRED_CONFIRMATION",
        label: "Deferred to Next Installment",
        status: record.status,
        amount: record.amount,
        date: record.relevantDate || null,
      });
    } else if (record.recordType === "CHARGE" && !attempts.some((attempt) =>
      attempt.transactionReference && attempt.transactionReference === record.transactionReference)) {
      events.push({
        type: "PAYMENT_RECORD",
        label: record.status === "PAID" || record.status === "REFUNDED" ? "Payment recorded" : `Payment ${record.status.toLowerCase()}`,
        status: record.status,
        method: record.settlementOption,
        date: record.relevantDate || null,
      });
    }
  }

  if (request.requestStatus === "WITHDRAWN" && request.withdrawnAt) {
    events.push({ type: "WITHDRAWN", label: "Withdrawn by the submitting Advisor", date: request.withdrawnAt });
  }

  return events.sort((left, right) => {
    const leftDate = left.date ? new Date(left.date).getTime() : Number.MAX_SAFE_INTEGER;
    const rightDate = right.date ? new Date(right.date).getTime() : Number.MAX_SAFE_INTEGER;
    return leftDate - rightDate;
  });
};

const loadHistory = async (student, viewer) => {
  const requests = await ExtraHoursRequest.find({ student: student._id })
    .populate("academicTerm", "academicYear season")
    .populate("requestedItems.course", "code name")
    .populate({ path: "requestingAdvisor", select: "user", populate: { path: "user", select: "fullName" } })
    .populate("decidedBy", "fullName role")
    .sort({ submittedAt: -1, _id: -1 })
    .lean();

  if (!requests.length) return [];
  const records = await FinancialRecord.find({
    student: student._id,
    extraHoursRequest: { $in: requests.map((request) => request._id) },
  }).sort({ relevantDate: 1, _id: 1 }).lean();
  const deferredReferences = [...new Set([
    ...requests.map((request) => request.deferredCharge?.installmentReference),
    ...records.filter((record) => record.recordType === "DEFERRED_CHARGE")
      .map((record) => record.deferredChargeReference),
  ].filter(Boolean))];
  const installments = deferredReferences.length
    ? await Installment.find({ student: student._id, reference: { $in: deferredReferences } })
      .select("reference dueDate deferredCharges").lean()
    : [];
  const installmentsByReference = new Map(installments.map((installment) => [installment.reference, installment]));
  const recordsByRequest = new Map();
  for (const record of records) {
    const key = String(record.extraHoursRequest);
    if (!recordsByRequest.has(key)) recordsByRequest.set(key, []);
    recordsByRequest.get(key).push(record);
  }

  return requests.map((request) => {
    const relatedRecords = recordsByRequest.get(String(request._id)) || [];
    const deferredRecord = relatedRecords.find((record) => recordCanProvideDeferredConfirmation(record, request));
    const paymentRecord = relatedRecords.find((record) => recordCanProvideReceipt(record, request));
    const installmentReference = request.deferredCharge?.installmentReference || deferredRecord?.deferredChargeReference;
    const installment = installmentReference ? installmentsByReference.get(installmentReference) : null;
    const linkedCharge = installment?.deferredCharges?.find((charge) =>
      String(charge.extraHoursRequest) === String(request._id) &&
      String(charge.financialRecord) === String(deferredRecord?._id) &&
      charge.amount === deferredRecord?.amount);
    const confirmationDate = request.deferredCharge?.confirmedAt || deferredRecord?.relevantDate;
    const validDeferredAmount = (request.totalCost == null || deferredRecord?.amount === request.totalCost) &&
      (request.deferredCharge?.amount == null || deferredRecord?.amount === request.deferredCharge.amount);
    const hasDeferredConfirmation = Boolean(deferredRecord && confirmationDate && validDeferredAmount &&
      (!installmentReference || (installment && linkedCharge && installment.dueDate)));
    const isDeferredRequest = request.settlementOption === "DEFERRED" ||
      request.settlementStatus === "DEFERRED_TO_NEXT_INSTALLMENT" ||
      (request.deferredCharge?.confirmedAt && request.deferredCharge?.status);
    const receiptType = isDeferredRequest && hasDeferredConfirmation
      ? "DEFERRED_PAYMENT_CONFIRMATION"
      : paymentRecord ? "PAYMENT_RECEIPT" : null;
    const canWithdraw = viewer?.role === "ADVISOR" && request.requestStatus === "OPEN" &&
      request.decisionStatus === "PENDING" && request.settlementStatus === "NONE" &&
      String(request.requestingAdvisor?._id || request.requestingAdvisor) === String(viewer.advisorId);

    return {
      requestId: String(request._id),
      academicTerm: request.academicTerm ? {
        academicYear: request.academicTerm.academicYear,
        season: request.academicTerm.season,
      } : null,
      requestedItems: (request.requestedItems || []).map((item) => ({
        code: item.course?.code || "Course unavailable",
        name: item.course?.name || "",
        requestedHours: item.requestedHours,
        subtotal: item.subtotal,
      })),
      totalRequestedHours: request.totalRequestedHours,
      totalCost: request.totalCost,
      requestStatus: request.requestStatus,
      requestStatusLabel: request.requestStatus === "WITHDRAWN" ? "Withdrawn" : "Open",
      submittedAt: request.submittedAt || null,
      withdrawnAt: request.withdrawnAt || null,
      decision: {
        status: request.decisionStatus,
        label: request.requestStatus === "WITHDRAWN" ? "Withdrawn before Coordinator decision"
          : request.decisionStatus === "APPROVED" ? "Approved"
          : request.decisionStatus === "REJECTED" ? "Rejected" : "Awaiting Coordinator Decision",
        actorRole: request.decidedBy?.role || null,
        actor: request.decidedBy?.fullName || null,
        coordinator: request.decidedBy?.role === "COORDINATOR" ? request.decidedBy.fullName : null,
        date: request.decidedAt || null,
        note: request.decisionNote || "",
      },
      settlement: {
        status: request.settlementStatus,
        label: requestSettlementLabel(request),
        option: request.settlementOption || null,
        intent: request.settlementIntent || null,
      },
      statusHistory: timelineFor(request, relatedRecords),
      receiptType,
      canWithdraw,
    };
  });
};

const getMyExtraHoursRequestHistory = async (viewer) => {
  const student = await getActiveAdvisingStudent(viewer);
  return loadHistory(student, viewer);
};

const getAdvisingStudentExtraHoursRequestHistory = async (viewer, studentId) => {
  if (typeof studentId !== "string" || !/^\d{2}-\d{5}$/.test(studentId)) {
    throw httpError(400, "A valid advising student identifier is required.");
  }
  const { student, advisorId } = await getStaffStudent(viewer, studentId);
  return loadHistory(student, { ...viewer, advisorId });
};

const withdrawExtraHoursRequest = async (viewer, studentId, requestId) => {
  if (viewer?.role !== "ADVISOR") throw httpError(403, "Only the requesting Advisor can withdraw an extra-hours request.");
  if (typeof studentId !== "string" || !/^\d{2}-\d{5}$/.test(studentId) ||
      typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "Valid advising student and extra-hours request identifiers are required.");
  }

  const user = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!user || user.role !== "ADVISOR" || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Advisor account is required.");
  }
  const advisor = await Advisor.findOne({ user: user._id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");
  const student = await Student.findOne({ studentId, studentType: "ADVISING" }).select("_id").lean();
  if (!student) throw httpError(404, "Advising student not found.");

  const withdrawnAt = new Date();
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: student._id,
      requestingAdvisor: advisor._id,
      requestStatus: "OPEN",
      decisionStatus: "PENDING",
      settlementStatus: "NONE",
    },
    { $set: { requestStatus: "WITHDRAWN", withdrawnAt } },
    { returnDocument: "after", runValidators: true }
  );

  if (updated) {
    try {
      const [recipient, coordinators] = await Promise.all([
        Student.findById(student._id).select("user").lean(),
        User.find({ role: "COORDINATOR", accountStatus: "ACTIVE" }).select("_id").lean(),
      ]);
      await notifyAffectedUsers({ actorUserId: viewer.id,
        recipientUserIds: [recipient?.user, ...coordinators.map((coordinator) => coordinator._id)],
        type: "EXTRA_HOURS_WITHDRAWN", title: "Extra-hours request withdrawn",
        message: `The extra-hours request for student ${studentId} was withdrawn.`,
        relatedEntity: { entityType: "ExtraHoursRequest", entityId: requestId } });
    } catch (error) { console.error("Failed to announce extra-hours withdrawal:", error); }
    return { requestId: String(requestId), requestStatus: "WITHDRAWN", withdrawnAt };
  }

  const current = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id }).select("requestingAdvisor requestStatus decisionStatus settlementStatus").lean();
  if (!current || String(current.requestingAdvisor) !== String(advisor._id)) {
    throw httpError(404, "Extra-hours request not found for this Advisor and student.");
  }
  throw httpError(409, "Only a pending request that has not been approved or settled can be withdrawn.");
};

module.exports = {
  getMyExtraHoursRequestHistory,
  getAdvisingStudentExtraHoursRequestHistory,
  withdrawExtraHoursRequest,
};
