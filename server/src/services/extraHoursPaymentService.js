const { randomUUID } = require("crypto");
const mongoose = require("mongoose");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const Student = require("../models/Student");
const WalletTransaction = require("../models/WalletTransaction");
const { getActiveAdvisingStudent } = require("./extraHoursSettlementChoiceService");
const { createSandboxCharge } = require("./sandboxPaymentGateway");
const { notifyRequestAdvisor } = require("./notificationService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const payForExtraHoursRequest = async (viewer, requestId, method) => {
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  if (!["WALLET", "GATEWAY"].includes(method)) {
    throw httpError(400, "Choose the wallet or the sandbox payment gateway.");
  }

  const session = await mongoose.startSession();
  const transactionReference = method === "WALLET"
    ? `WALLET-${randomUUID()}`
    : null;
  let outcome;
  try {
    await session.withTransaction(async () => {
      const student = await getActiveAdvisingStudent(viewer, session);
      const request = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id })
        .session(session);
      if (!request) throw httpError(404, "Extra-hours request not found.");
      if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" ||
          request.settlementStatus !== "AWAITING_PAYMENT_CHOICE" || request.settlementIntent !== "PAY_NOW") {
        throw httpError(409, "This request is not approved and awaiting a pay-now settlement.");
      }

      const amount = request.totalCost;
      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw httpError(409, "The approved request has an invalid payment amount.");
      }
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
      if (!items.length || calculatedTotal !== amount) {
        throw httpError(409, "The approved request total does not match its itemized course charges.");
      }

      const now = new Date();
      let reference = transactionReference;
      let walletBalance = null;
      if (method === "WALLET") {
        const updatedStudent = await Student.findOneAndUpdate(
          { _id: student._id, studentType: "ADVISING", walletBalance: { $gte: amount } },
          { $inc: { walletBalance: -amount } },
          { session, new: true, runValidators: true }
        );
        if (!updatedStudent) {
          throw httpError(402, "Your wallet balance is not enough to pay this request.");
        }
        walletBalance = updatedStudent.walletBalance;
      } else {
        const charge = await createSandboxCharge({ amount, requestId: String(request._id) });
        if (charge.status !== "SUCCESS" || charge.amount !== amount || !charge.transactionReference) {
          throw httpError(503, "A verified sandbox gateway is not configured. You can pay from your wallet instead.");
        }
        reference = charge.transactionReference;
      }

      const requestUpdate = await ExtraHoursRequest.updateOne(
        {
          _id: request._id,
          student: student._id,
          requestStatus: "OPEN",
          decisionStatus: "APPROVED",
          settlementStatus: "AWAITING_PAYMENT_CHOICE",
          settlementIntent: "PAY_NOW",
        },
        {
          $set: { settlementStatus: "PAID", settlementOption: method },
          $push: { paymentAttempts: { method, status: "SUCCESS", transactionReference: reference, attemptedAt: now } },
          $inc: { __v: 1 },
        },
        { session, runValidators: true }
      );
      if (requestUpdate.modifiedCount !== 1) {
        throw httpError(409, "This request was already settled. Refresh your requests and try again.");
      }

      if (method === "WALLET") {
        const walletTransaction = new WalletTransaction({
          student: student._id,
          type: "PAYMENT_DEBIT",
          amount,
          balanceAfterTransaction: walletBalance,
          extraHoursRequest: request._id,
          reference,
          description: "Extra-hours request payment",
          transactionDate: now,
        });
        await walletTransaction.save({ session });
      }

      const financialRecord = new FinancialRecord({
        student: student._id,
        extraHoursRequest: request._id,
        recordType: "CHARGE",
        amount,
        settlementOption: method,
        transactionReference: reference,
        status: "PAID",
        relevantDate: now,
        createdBy: viewer.id,
      });
      await financialRecord.save({ session });

      outcome = {
        requestId: String(request._id),
        status: "PAID",
        method,
        amount,
        transactionReference: reference,
        walletBalance,
      };
    });
    if (outcome) await notifyRequestAdvisor({ actorUserId: viewer.id, requestId: outcome.requestId,
      type: "EXTRA_HOURS_PAID", title: "Extra-hours request paid",
      message: "The student paid the approved extra-hours request." });
    return outcome;
  } finally {
    await session.endSession();
  }
};

const simulateSandboxGatewayOutcome = async (viewer, requestId, outcome, previousAttemptReference = null) => {
  if (process.env.NODE_ENV === "production") {
    throw httpError(503, "The local gateway simulator is available only outside production.");
  }
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  if (!["SUCCESS", "FAILED", "CANCELLED"].includes(outcome)) {
    throw httpError(400, "Choose a valid local sandbox payment outcome.");
  }
  if (previousAttemptReference !== null &&
      (typeof previousAttemptReference !== "string" || previousAttemptReference.length > 120)) {
    throw httpError(400, "The previous payment attempt reference is invalid.");
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const student = await getActiveAdvisingStudent(viewer, session);
      const request = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id }).session(session);
      if (!request) throw httpError(404, "Extra-hours request not found.");
      if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" ||
          request.settlementIntent !== "PAY_NOW") {
        throw httpError(409, "This request is not approved for a pay-now gateway attempt.");
      }

      const attempts = request.paymentAttempts || [];
      const lastAttempt = attempts[attempts.length - 1] || null;
      const isFirstAttempt = request.settlementStatus === "AWAITING_PAYMENT_CHOICE" &&
        request.settlementOption !== "GATEWAY";
      const isRetry = ["FAILED", "CANCELLED"].includes(request.settlementStatus) &&
        request.settlementOption === "GATEWAY" && lastAttempt?.method === "GATEWAY" &&
        ["FAILED", "CANCELLED"].includes(lastAttempt.status) &&
        previousAttemptReference && previousAttemptReference === lastAttempt.transactionReference;
      if (!isFirstAttempt && !isRetry) {
        throw httpError(409, "This gateway attempt is no longer available. Refresh the request and try again.");
      }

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

      const now = new Date();
      const transactionReference = `GUC-SANDBOX-${randomUUID()}`;
      request.settlementStatus = outcome === "SUCCESS" ? "PAID" : outcome;
      request.settlementOption = "GATEWAY";
      request.paymentAttempts.push({
        method: "GATEWAY",
        status: outcome,
        transactionReference,
        attemptedAt: now,
      });
      await request.save({ session, validateModifiedOnly: true });

      if (outcome === "SUCCESS") {
        await new FinancialRecord({
          student: student._id,
          extraHoursRequest: request._id,
          recordType: "CHARGE",
          amount,
          settlementOption: "GATEWAY",
          transactionReference,
          status: "PAID",
          relevantDate: now,
          createdBy: viewer.id,
        }).save({ session });
      }

      result = {
        requestId: String(request._id),
        status: request.settlementStatus,
        outcome,
        amount,
        transactionReference,
      };
    });
    if (result) await notifyRequestAdvisor({ actorUserId: viewer.id, requestId: result.requestId,
      type: `EXTRA_HOURS_GATEWAY_${result.status}`, title: `Extra-hours payment ${result.status.toLowerCase()}`,
      message: `The student's extra-hours payment attempt ${result.status.toLowerCase()}.` });
    return result;
  } finally {
    await session.endSession();
  }
};

module.exports = { payForExtraHoursRequest, simulateSandboxGatewayOutcome };
