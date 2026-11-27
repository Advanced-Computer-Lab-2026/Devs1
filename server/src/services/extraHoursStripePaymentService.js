const mongoose = require("mongoose");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const Student = require("../models/Student");
const { getActiveAdvisingStudent, assertNoSettledDuplicateRequest } = require("./extraHoursSettlementChoiceService");
const stripeGateway = require("./stripeGateway");
const { notifyRequestAdvisor, notifyStudentOnPayment } = require("./notificationService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const isRetryable = (request) => {
  const last = request.paymentAttempts?.[request.paymentAttempts.length - 1];
  return ["FAILED", "CANCELLED"].includes(request.settlementStatus) &&
    request.settlementOption === "GATEWAY" && last?.method === "GATEWAY" &&
    ["FAILED", "CANCELLED"].includes(last.status);
};
const isPending = (request) => {
  const last = request.paymentAttempts?.[request.paymentAttempts.length - 1];
  return request.settlementStatus === "AWAITING_PAYMENT_CHOICE" &&
    request.settlementOption === "GATEWAY" && last?.method === "GATEWAY" && last.status === "PENDING";
};
const checkAmount = (request) => {
  const amount = request.totalCost;
  const items = request.requestedItems || [];
  const calculatedTotal = items.reduce((sum, item) => {
    const expectedPrice = item.pricingCategory === "REPEATED_COURSE" ? 1000
      : item.pricingCategory === "NEW_COURSE" ? 800 : null;
    if (!Number.isSafeInteger(item.requestedHours) || item.requestedHours < 1 ||
        expectedPrice === null || item.pricePerHour !== expectedPrice ||
        item.subtotal !== item.requestedHours * expectedPrice) {
      throw httpError(409, "The approved request contains an invalid itemized course charge.");
    }
    return sum + item.subtotal;
  }, 0);
  if (!Number.isSafeInteger(amount) || amount <= 0 || !items.length || calculatedTotal !== amount) {
    throw httpError(409, "The approved request total does not match its itemized course charges.");
  }
  return amount;
};

const validateSession = (stripeSession, requestId, studentId, amount) => {
  if (!stripeSession || stripeSession.livemode !== false || stripeSession.mode !== "payment" ||
      stripeSession.client_reference_id !== requestId ||
      stripeSession.metadata?.extra_hours_request_id !== requestId ||
      stripeSession.metadata?.student_id !== studentId ||
      stripeSession.currency !== "egp" || stripeSession.amount_total !== amount * 100 ||
      typeof stripeSession.id !== "string" || !stripeSession.id.startsWith("cs_test_")) {
    throw httpError(409, "Stripe's test checkout details do not match the approved request.");
  }
};

const ownedRequest = async (viewer, requestId) => {
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  const student = await getActiveAdvisingStudent(viewer);
  const request = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id });
  if (!request) throw httpError(404, "Extra-hours request not found.");
  if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" ||
      request.settlementIntent !== "PAY_NOW") {
    throw httpError(409, "This request is not approved for a pay-now gateway attempt.");
  }
  const amount = checkAmount(request);
  return { student, request, amount };
};

const attachSessionToPendingAttempt = async (requestId, studentId, stripeSession) => {
  const attached = await ExtraHoursRequest.updateOne({
    _id: requestId,
    student: studentId,
    paymentAttempts: {
      $elemMatch: { method: "GATEWAY", status: "PENDING", transactionReference: { $exists: false } },
    },
  }, {
    $set: { "paymentAttempts.$.transactionReference": stripeSession.id },
    $inc: { __v: 1 },
  }, { runValidators: true });
  if (attached.modifiedCount === 1) return;
  const current = await ExtraHoursRequest.findOne({ _id: requestId, student: studentId }).lean();
  const latestAttempt = current?.paymentAttempts?.[current.paymentAttempts.length - 1];
  if (latestAttempt?.transactionReference === stripeSession.id && latestAttempt.status === "PENDING") return;
  throw httpError(409, "The Stripe checkout session could not be linked to this payment attempt.");
};

const openSessionForAttempt = async ({ request, student, amount, attemptNumber }) => {
  let stripeSession;
  try {
    stripeSession = await stripeGateway.createCheckoutSession({
      requestId: String(request._id),
      studentId: String(student._id),
      amount,
      attemptNumber,
    });
  } catch (error) {
    if (error.statusCode === 409) {
      await ExtraHoursRequest.updateOne({
        _id: request._id,
        student: student._id,
        settlementStatus: "AWAITING_PAYMENT_CHOICE",
        paymentAttempts: {
          $elemMatch: { method: "GATEWAY", status: "PENDING", transactionReference: { $exists: false } },
        },
      }, {
        $set: {
          settlementStatus: "FAILED",
          "paymentAttempts.$.status": "FAILED",
        },
        $inc: { __v: 1 },
      }, { runValidators: true });
    }
    throw error;
  }
  validateSession(stripeSession, String(request._id), String(student._id), amount);
  if (stripeSession.status !== "open" || typeof stripeSession.url !== "string") {
    throw httpError(502, "Stripe did not return an open test checkout session.");
  }
  await attachSessionToPendingAttempt(request._id, student._id, stripeSession);
  return { sessionId: stripeSession.id, url: stripeSession.url, resumed: attemptNumber < request.paymentAttempts.length - 1 };
};

const recordSessionOutcome = async (stripeSession, outcome) => {
  const requestId = stripeSession?.metadata?.extra_hours_request_id;
  const studentId = stripeSession?.metadata?.student_id;
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId) ||
      typeof studentId !== "string" || !/^[0-9a-fA-F]{24}$/.test(studentId)) {
    throw httpError(400, "Stripe payment metadata is missing or invalid.");
  }

  const dbSession = await mongoose.startSession();
  let result = null;
  let newlyPaid = false;
  let studentObjectId = null;
  let paidAmount = null;
  let financialRecordId = null;
  try {
    await dbSession.withTransaction(async () => {
      const request = await ExtraHoursRequest.findOne({ _id: requestId, student: studentId }).session(dbSession);
      if (!request) throw httpError(404, "The Stripe payment request was not found.");
      const amount = checkAmount(request);
      validateSession(stripeSession, String(request._id), String(request.student), amount);
      const attempt = (request.paymentAttempts || []).find((item) =>
        item.method === "GATEWAY" && item.transactionReference === stripeSession.id
      );
      if (!attempt) throw httpError(409, "The Stripe checkout session is not linked to a recorded payment attempt.");

      if (outcome === "SUCCESS") {
        if (stripeSession.payment_status !== "paid" || stripeSession.status !== "complete") {
          throw httpError(409, "Stripe has not confirmed this payment as paid.");
        }
        if (attempt.status === "SUCCESS") {
          result = { requestId: String(request._id), transactionReference: stripeSession.id, status: "PAID" };
          return;
        }
        if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" ||
            request.settlementIntent !== "PAY_NOW" || request.settlementOption !== "GATEWAY" ||
            request.settlementStatus === "PAID") {
          throw httpError(409, "This approved request can no longer accept a Stripe payment.");
        }
        await assertNoSettledDuplicateRequest(request, dbSession);
        const now = new Date();
        const studentProfile = await Student.findById(request.student).select("user").session(dbSession).lean();
        if (!studentProfile?.user) throw httpError(409, "The Stripe payment is not linked to an active student profile.");
        attempt.status = "SUCCESS";
        attempt.attemptedAt = attempt.attemptedAt || now;
        request.settlementStatus = "PAID";
        await request.save({ session: dbSession, validateModifiedOnly: true });
        const financialRecord = new FinancialRecord({
          student: request.student,
          extraHoursRequest: request._id,
          recordType: "CHARGE",
          amount,
          settlementOption: "GATEWAY",
          transactionReference: stripeSession.id,
          status: "PAID",
          relevantDate: now,
          createdBy: studentProfile.user,
        });
        await financialRecord.save({ session: dbSession });
        studentObjectId = request.student;
        paidAmount = amount;
        financialRecordId = financialRecord._id;
        result = { requestId: String(request._id), transactionReference: stripeSession.id, status: "PAID" };
        result.actorUserId = String(studentProfile.user);
        newlyPaid = true;
        return;
      }

      if (!["FAILED", "CANCELLED"].includes(outcome)) {
        throw httpError(400, "Invalid Stripe payment outcome.");
      }
      if (attempt.status !== "PENDING") {
        result = { requestId: String(request._id), transactionReference: stripeSession.id, status: attempt.status };
        return;
      }
      attempt.status = outcome;
      const latestAttempt = request.paymentAttempts[request.paymentAttempts.length - 1];
      if (latestAttempt === attempt && request.settlementStatus !== "PAID") {
        request.settlementStatus = outcome;
      }
      await request.save({ session: dbSession, validateModifiedOnly: true });
      result = { requestId: String(request._id), transactionReference: stripeSession.id, status: outcome };
    });
  } finally {
    await dbSession.endSession();
  }

  if (newlyPaid && result) {
    await notifyRequestAdvisor({ actorUserId: result.actorUserId, requestId: result.requestId,
      type: "EXTRA_HOURS_PAID", title: "Extra-hours request paid",
      message: "The student paid the approved extra-hours request through Stripe test mode." });
    try {
      await notifyStudentOnPayment({
        studentUserId: result.actorUserId,
        studentObjectId,
        amount: paidAmount,
        transactionReference: result.transactionReference,
        recordId: financialRecordId,
      });
    } catch (err) {
      console.error("Failed to notify student on Stripe payment:", err);
    }
  }
  return result;
};

const createOrResumeStripeCheckout = async (viewer, requestId) => {
  const { student, request, amount } = await ownedRequest(viewer, requestId);
  stripeGateway.ensureTestModeConfiguration();
  if (isPending(request)) {
    const lastAttempt = request.paymentAttempts[request.paymentAttempts.length - 1];
    if (!lastAttempt.transactionReference) {
      return openSessionForAttempt({ request, student, amount, attemptNumber: request.paymentAttempts.length - 1 });
    }
    const currentSession = await stripeGateway.getCheckoutSession(lastAttempt.transactionReference);
    validateSession(currentSession, String(request._id), String(student._id), amount);
    if (currentSession.status === "open" && currentSession.url) {
      return { sessionId: currentSession.id, url: currentSession.url, resumed: true };
    }
    if (currentSession.status === "complete") {
      return { sessionId: currentSession.id, url: null, awaitingConfirmation: true };
    }
    if (currentSession.status === "expired") await recordSessionOutcome(currentSession, "CANCELLED");
  }

  const refreshed = await ExtraHoursRequest.findOne({ _id: request._id, student: student._id });
  const canStartFirst = refreshed.settlementStatus === "AWAITING_PAYMENT_CHOICE" &&
    refreshed.settlementOption !== "GATEWAY" && !refreshed.paymentAttempts?.some((item) => item.status === "PENDING");
  const canRetry = isRetryable(refreshed);
  if (!canStartFirst && !canRetry) {
    throw httpError(409, "This request is no longer available for a new Stripe payment. Refresh and try again.");
  }
  await assertNoSettledDuplicateRequest(refreshed);

  const attemptNumber = refreshed.paymentAttempts.length;
  const updateFilter = {
    _id: refreshed._id,
    student: student._id,
    requestStatus: "OPEN",
    decisionStatus: "APPROVED",
    settlementIntent: "PAY_NOW",
    ...(canRetry
      ? { settlementStatus: { $in: ["FAILED", "CANCELLED"] }, settlementOption: "GATEWAY" }
      : { settlementStatus: "AWAITING_PAYMENT_CHOICE", settlementOption: { $ne: "GATEWAY" } }),
  };
  const reserved = await ExtraHoursRequest.updateOne(updateFilter, {
    $set: { settlementStatus: "AWAITING_PAYMENT_CHOICE", settlementOption: "GATEWAY" },
    $push: { paymentAttempts: {
      method: "GATEWAY", status: "PENDING", attemptedAt: new Date(),
    } },
    $inc: { __v: 1 },
  }, { runValidators: true });

  if (reserved.modifiedCount !== 1) {
    const latest = await ExtraHoursRequest.findOne({ _id: refreshed._id, student: student._id }).lean();
    const latestAttempt = latest?.paymentAttempts?.[latest.paymentAttempts.length - 1];
    if (latestAttempt?.method === "GATEWAY" && latestAttempt.status === "PENDING") {
      if (!latestAttempt.transactionReference) {
        return openSessionForAttempt({ request: latest, student, amount, attemptNumber: latest.paymentAttempts.length - 1 });
      }
      const existing = await stripeGateway.getCheckoutSession(latestAttempt.transactionReference);
      validateSession(existing, String(refreshed._id), String(student._id), amount);
      if (existing.status === "open" && existing.url) {
        return { sessionId: existing.id, url: existing.url, resumed: true };
      }
    }
    throw httpError(409, "Another payment attempt was started. Refresh the page and continue that checkout.");
  }

  const reservedRequest = await ExtraHoursRequest.findOne({ _id: refreshed._id, student: student._id }).lean();
  return openSessionForAttempt({ request: reservedRequest, student, amount, attemptNumber });
};

const cancelStripeCheckout = async (viewer, requestId) => {
  const { student, request, amount } = await ownedRequest(viewer, requestId);
  const attempt = request.paymentAttempts?.[request.paymentAttempts.length - 1];
  if (!isPending(request) || !attempt?.transactionReference) {
    return { status: request.settlementStatus, transactionReference: attempt?.transactionReference || null };
  }
  let stripeSession = await stripeGateway.getCheckoutSession(attempt.transactionReference);
  validateSession(stripeSession, String(request._id), String(student._id), amount);
  if (stripeSession.status === "open" && stripeSession.payment_status !== "paid") {
    try {
      stripeSession = await stripeGateway.expireCheckoutSession(stripeSession.id);
    } catch {
      stripeSession = await stripeGateway.getCheckoutSession(attempt.transactionReference);
    }
  }
  if (stripeSession.status === "expired") {
    await recordSessionOutcome(stripeSession, "CANCELLED");
  }
  const refreshed = await ExtraHoursRequest.findOne({ _id: request._id, student: student._id }).lean();
  return { status: refreshed.settlementStatus, transactionReference: attempt.transactionReference };
};

const getStripePaymentStatus = async (viewer, requestId, sessionId) => {
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  if (typeof sessionId !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
    throw httpError(400, "A valid Stripe test checkout session is required.");
  }
  const student = await getActiveAdvisingStudent(viewer);
  const request = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id }).lean();
  if (!request) throw httpError(404, "Extra-hours request not found.");
  const attempt = request.paymentAttempts?.find((item) => item.method === "GATEWAY" && item.transactionReference === sessionId);
  if (!attempt) throw httpError(404, "This Stripe session is not linked to your request.");
  return {
    requestId: String(request._id),
    settlementStatus: request.settlementStatus,
    attemptStatus: attempt.status,
    transactionReference: attempt.transactionReference,
    attemptedAt: attempt.attemptedAt,
  };
};

const processStripeWebhook = async (event) => {
  const handledEvents = new Set([
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
    "checkout.session.async_payment_failed",
    "checkout.session.expired",
  ]);
  if (!handledEvents.has(event?.type)) return { received: true, ignored: true };
  const stripeSession = event?.data?.object;
  if (!stripeSession || !String(stripeSession.id || "").startsWith("cs_test_")) {
    throw httpError(400, "The Stripe event does not contain a test checkout session.");
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    if (stripeSession.payment_status !== "paid") return { received: true, status: "PENDING" };
    await recordSessionOutcome(stripeSession, "SUCCESS");
  } else if (event.type === "checkout.session.expired") {
    await recordSessionOutcome(stripeSession, "CANCELLED");
  } else if (event.type === "checkout.session.async_payment_failed") {
    await recordSessionOutcome(stripeSession, "FAILED");
  }
  return { received: true };
};

module.exports = {
  createOrResumeStripeCheckout,
  cancelStripeCheckout,
  getStripePaymentStatus,
  processStripeWebhook,
};
