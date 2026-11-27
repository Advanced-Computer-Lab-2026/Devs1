const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const Installment = require("../models/Installment");
const Student = require("../models/Student");
const User = require("../models/User");
const mongoose = require("mongoose");
const { notifyStudentOnDeferredCharge, notifyRequestAdvisor } = require("./notificationService");
const { assignPendingDeferredCharges } = require("./deferredChargeInstallmentService");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const getActiveAdvisingStudent = async (viewer, session = null) => {
  if (viewer?.role !== "STUDENT") {
    throw httpError(403, "Only an Advising Student can choose an extra-hours settlement path.");
  }

  let userQuery = User.findById(viewer.id).select("role accountStatus");
  if (session) userQuery = userQuery.session(session);
  const user = await userQuery.lean();
  if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Student account is required.");
  }

  let studentQuery = Student.findOne({ user: user._id }).select("_id studentType");
  if (session) studentQuery = studentQuery.session(session);
  const student = await studentQuery.lean();
  if (!student) throw httpError(404, "No student profile is linked to this account.");
  if (student.studentType !== "ADVISING") {
    throw httpError(403, "Extra-hours settlement choices are available to Advising Students only.");
  }
  return student;
};

const toChoiceRequest = (request) => ({
  requestId: String(request._id),
  academicTerm: request.academicTerm ? {
    academicYear: request.academicTerm.academicYear,
    season: request.academicTerm.season,
  } : null,
  requestedItems: (request.requestedItems || []).map((item) => ({
    courseId: item.course?._id ? String(item.course._id) : null,
    code: item.course?.code || "Unknown",
    name: item.course?.name || "",
    requestedHours: item.requestedHours,
    pricePerHour: item.pricePerHour,
    subtotal: item.subtotal,
  })),
  totalRequestedHours: request.totalRequestedHours,
  totalCost: request.totalCost,
  decisionNote: request.decisionNote || "",
  decidedAt: request.decidedAt || null,
  settlementStatus: request.settlementStatus,
  settlementOption: request.settlementOption || null,
  settlementIntent: request.settlementIntent || null,
  lastPaymentAttempt: (request.paymentAttempts || []).length
    ? (() => {
      const attempt = request.paymentAttempts[request.paymentAttempts.length - 1];
      return {
        method: attempt.method,
        status: attempt.status,
        transactionReference: attempt.transactionReference || null,
        attemptedAt: attempt.attemptedAt || null,
      };
    })()
    : null,
});

const isRetryableGatewayRequest = (request) => {
  const lastAttempt = request.paymentAttempts?.[request.paymentAttempts.length - 1] || null;
  return ["FAILED", "CANCELLED"].includes(request.settlementStatus) &&
    request.settlementOption === "GATEWAY" && request.settlementIntent === "PAY_NOW" &&
    lastAttempt?.method === "GATEWAY" &&
    ["FAILED", "CANCELLED"].includes(lastAttempt.status);
};

const hasPendingGatewayAttempt = (request) => (request.paymentAttempts || [])
  .some((attempt) => attempt.method === "GATEWAY" && attempt.status === "PENDING");

// Requirement 91 (E91): an approved request stays Awaiting Payment Choice until
// one option is confirmed. After a gateway attempt was cancelled or failed (and
// no checkout is still open) the student may retry the gateway, pay from the
// wallet, or move the charge to the next installment.
const isOpenForSettlementChoice = (request) => !hasPendingGatewayAttempt(request) &&
  (request.settlementStatus === "AWAITING_PAYMENT_CHOICE" || isRetryableGatewayRequest(request));

const PENDING_GATEWAY_MESSAGE = "A Stripe checkout is still in progress. Finish or cancel it before choosing another payment option.";

// Defence in depth against paying twice for a course: refuse a payment or a
// deferred charge when another open approved request for the same term and
// course is already paid or deferred.
const assertNoSettledDuplicateRequest = async (request, session = null) => {
  const courseIds = (request.requestedItems || []).map((item) => item.course?._id || item.course);
  if (!courseIds.length) return;
  let query = ExtraHoursRequest.findOne({
    _id: { $ne: request._id },
    student: request.student?._id || request.student,
    academicTerm: request.academicTerm?._id || request.academicTerm,
    requestStatus: "OPEN",
    decisionStatus: "APPROVED",
    settlementStatus: { $in: ["PAID", "DEFERRED_TO_NEXT_INSTALLMENT"] },
    "requestedItems.course": { $in: courseIds },
  }).select("requestedItems.course settlementStatus").populate("requestedItems.course", "code");
  if (session) query = query.session(session);
  const duplicate = await query.lean();
  if (!duplicate) return;
  const requested = new Set(courseIds.map(String));
  const codes = duplicate.requestedItems
    .filter((item) => requested.has(String(item.course?._id || item.course)))
    .map((item) => item.course?.code || "A course");
  throw Object.assign(new Error(`${codes.join(", ")} already has another ${duplicate.settlementStatus === "PAID" ? "paid" : "deferred"} extra-hours request for this term, so this request cannot be settled.`), { statusCode: 409 });
};

const getMyExtraHoursRequestsAwaitingChoice = async (viewer) => {
  const student = await getActiveAdvisingStudent(viewer);
  const requests = await ExtraHoursRequest.find({
    student: student._id,
    requestStatus: "OPEN",
    decisionStatus: "APPROVED",
    $or: [
      { settlementStatus: "AWAITING_PAYMENT_CHOICE" },
      {
        settlementStatus: { $in: ["FAILED", "CANCELLED"] },
        settlementOption: "GATEWAY",
        settlementIntent: "PAY_NOW",
      },
    ],
  })
    .populate("academicTerm", "academicYear season")
    .populate("requestedItems.course", "code name")
    .sort({ decidedAt: -1, _id: -1 })
    .lean();

  return requests
    .filter((request) =>
      request.settlementStatus === "AWAITING_PAYMENT_CHOICE" || isRetryableGatewayRequest(request)
    )
    .map(toChoiceRequest);
};

const getMyExtraHoursRequestForCheckout = async (viewer, requestId) => {
  const student = await getActiveAdvisingStudent(viewer);
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  const request = await ExtraHoursRequest.findOne({
    _id: requestId,
    student: student._id,
    requestStatus: "OPEN",
    decisionStatus: "APPROVED",
  })
    .populate("academicTerm", "academicYear season")
    .populate("requestedItems.course", "code name")
    .lean();

  if (!request) throw httpError(404, "This approved extra-hours request was not found for your account.");
  if (request.settlementIntent !== "PAY_NOW") {
    throw httpError(409, "Choose Pay now for this request before opening card checkout.");
  }
  const retryableGateway = isRetryableGatewayRequest(request);
  if (request.settlementStatus !== "AWAITING_PAYMENT_CHOICE" && !retryableGateway) {
    throw httpError(409, "This request is no longer awaiting a gateway payment or eligible retry.");
  }

  return toChoiceRequest(request);
};

const chooseExtraHoursSettlementIntent = async (viewer, requestId, settlementIntent) => {
  const student = await getActiveAdvisingStudent(viewer);
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  if (!["PAY_NOW", "NEXT_INSTALLMENT"].includes(settlementIntent)) {
    throw httpError(400, "Choose to pay now or add the amount to the next university installment.");
  }

  const previous = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id,
    requestStatus: "OPEN", decisionStatus: "APPROVED" })
    .select("settlementIntent settlementStatus settlementOption paymentAttempts").lean();
  if (previous && hasPendingGatewayAttempt(previous)) throw httpError(409, PENDING_GATEWAY_MESSAGE);
  // A cancelled or failed gateway attempt returns the request to Awaiting
  // Payment Choice; the final option is recorded only when one is confirmed.
  const reopenAfterGateway = Boolean(previous) && isOpenForSettlementChoice(previous) &&
    previous.settlementStatus !== "AWAITING_PAYMENT_CHOICE";
  const updated = !previous || !isOpenForSettlementChoice(previous) ? null : await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: student._id,
      requestStatus: "OPEN",
      decisionStatus: "APPROVED",
      settlementStatus: previous.settlementStatus,
      paymentAttempts: { $size: (previous.paymentAttempts || []).length,
        $not: { $elemMatch: { method: "GATEWAY", status: "PENDING" } } },
    },
    reopenAfterGateway
      ? { $set: { settlementIntent, settlementStatus: "AWAITING_PAYMENT_CHOICE" }, $unset: { settlementOption: 1 }, $inc: { __v: 1 } }
      : { $set: { settlementIntent } },
    { new: true, runValidators: true }
  )
    .populate("academicTerm", "academicYear season")
    .populate("requestedItems.course", "code name")
    .lean();

  if (updated) {
    if (previous?.settlementIntent !== settlementIntent) {
      await notifyRequestAdvisor({ actorUserId: viewer.id, requestId,
        type: "EXTRA_HOURS_SETTLEMENT_CHOSEN", title: "Extra-hours settlement selected",
        message: `The student selected ${settlementIntent === "PAY_NOW" ? "pay now" : "the next installment"} for the approved request.` });
    }
    return toChoiceRequest(updated);
  }

  const ownedRequest = await ExtraHoursRequest.exists({ _id: requestId, student: student._id });
  if (!ownedRequest) throw httpError(404, "Extra-hours request not found.");
  throw httpError(409, "This request is no longer awaiting a settlement choice.");
};

const confirmExtraHoursDeferredCharge = async (viewer, requestId) => {
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }

  const session = await mongoose.startSession();
  let result;
  let studentObjectId = null;
  try {
    await session.withTransaction(async () => {
      const student = await getActiveAdvisingStudent(viewer, session);
      studentObjectId = student._id;
      const request = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id }).session(session);
      if (!request) throw httpError(404, "Extra-hours request not found.");
      if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" ||
          request.settlementStatus !== "AWAITING_PAYMENT_CHOICE" || request.settlementIntent !== "NEXT_INSTALLMENT") {
        throw httpError(409, "Choose the next installment for an approved request before confirming its deferred charge.");
      }
      if (hasPendingGatewayAttempt(request)) throw httpError(409, PENDING_GATEWAY_MESSAGE);
      await assertNoSettledDuplicateRequest(request, session);

      const amount = request.totalCost;
      const items = request.requestedItems || [];
      const calculatedTotal = items.reduce((sum, item) => {
        const expectedPrice = item.pricingCategory === "REPEATED_COURSE" ? 1000
          : item.pricingCategory === "NEW_COURSE" ? 800 : null;
        if (!Number.isSafeInteger(item.requestedHours) || item.requestedHours < 1 ||
            expectedPrice === null || item.pricePerHour !== expectedPrice ||
            item.subtotal !== item.requestedHours * expectedPrice) {
          throw httpError(409, "The approved request contains an invalid itemized deferred charge.");
        }
        return sum + item.subtotal;
      }, 0);
      if (!Number.isSafeInteger(amount) || amount <= 0 || !items.length || calculatedTotal !== amount) {
        throw httpError(409, "The approved request total does not match its itemized deferred charge.");
      }

      const now = new Date();
      const installment = await Installment.findOne({ student: student._id, dueDate: { $gt: now } })
        .sort({ dueDate: 1, _id: 1 }).session(session);

      const financialRecord = new FinancialRecord({
        student: student._id,
        extraHoursRequest: request._id,
        recordType: "DEFERRED_CHARGE",
        amount,
        settlementOption: "DEFERRED",
        ...(installment ? { deferredChargeReference: installment.reference } : {}),
        status: "OUTSTANDING",
        relevantDate: now,
        createdBy: viewer.id,
      });
      await financialRecord.save({ session });

      if (installment) {
        installment.deferredCharges.push({
          financialRecord: financialRecord._id,
          extraHoursRequest: request._id,
          amount,
          addedAt: now,
        });
        await installment.save({ session });
      }

      const updated = await ExtraHoursRequest.updateOne({
        _id: request._id,
        student: student._id,
        requestStatus: "OPEN",
        decisionStatus: "APPROVED",
        settlementStatus: "AWAITING_PAYMENT_CHOICE",
        settlementIntent: "NEXT_INSTALLMENT",
        paymentAttempts: { $not: { $elemMatch: { method: "GATEWAY", status: "PENDING" } } },
      }, {
        $set: {
          settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT",
          settlementOption: "DEFERRED",
          deferredCharge: {
            ...(installment ? { installmentReference: installment.reference } : {}),
            amount,
            confirmedAt: now,
            status: "OUTSTANDING",
          },
        },
        $inc: { __v: 1 },
      }, { session, runValidators: true });
      if (updated.modifiedCount !== 1) {
        throw httpError(409, "This request was already settled. Refresh your requests and try again.");
      }

      result = {
        requestId: String(request._id),
        status: "DEFERRED_TO_NEXT_INSTALLMENT",
        amount,
        installment: installment
          ? { reference: installment.reference, dueDate: installment.dueDate, totalAmount: installment.totalAmount }
          : null,
        pendingInstallmentAssignment: !installment,
        confirmedAt: now,
        financialRecordId: String(financialRecord._id),
      };
    });
  } finally {
    await session.endSession();
  }

  // An installment could be created while confirmation is committing. Recheck
  // after commit so the charge is linked even if its creation hook raced us.
  if (result && !result.installment) {
    try {
      const installment = await assignPendingDeferredCharges(studentObjectId);
      if (installment) {
        result.installment = {
          reference: installment.reference,
          dueDate: installment.dueDate,
          totalAmount: installment.totalAmount,
        };
        result.pendingInstallmentAssignment = false;
      }
    } catch (error) {
      console.error("Unable to attach the confirmed deferred charge to the next installment:", error);
    }
  }

  if (result && result.status === "DEFERRED_TO_NEXT_INSTALLMENT") {
    try {
      const student = await Student.findById(studentObjectId).select("studentId user").lean();
      await notifyStudentOnDeferredCharge({
        studentObjectId,
        studentUserId: student?.user,
        studentId: student?.studentId,
        amount: result.amount,
        deferredChargeReference: result.installment?.reference,
        recordId: result.financialRecordId,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on deferred charge:", notifErr);
    }
  }

  if (result) await notifyRequestAdvisor({ actorUserId: viewer.id, requestId: result.requestId,
    type: "EXTRA_HOURS_DEFERRED", title: "Extra-hours charge deferred",
    message: "The student confirmed the approved extra-hours charge for the next installment." });

  return result;
};

module.exports = {
  getActiveAdvisingStudent,
  isRetryableGatewayRequest,
  hasPendingGatewayAttempt,
  assertNoSettledDuplicateRequest,
  PENDING_GATEWAY_MESSAGE,
  getMyExtraHoursRequestsAwaitingChoice,
  getMyExtraHoursRequestForCheckout,
  chooseExtraHoursSettlementIntent,
  confirmExtraHoursDeferredCharge,
};
