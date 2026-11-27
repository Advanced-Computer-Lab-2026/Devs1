const { randomUUID } = require("crypto");
const mongoose = require("mongoose");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const Student = require("../models/Student");
const WalletTransaction = require("../models/WalletTransaction");
const {
  getActiveAdvisingStudent,
  isRetryableGatewayRequest,
  hasPendingGatewayAttempt,
  assertNoSettledDuplicateRequest,
  PENDING_GATEWAY_MESSAGE,
} = require("./extraHoursSettlementChoiceService");
const { notifyRequestAdvisor, notifyStudentOnPayment } = require("./notificationService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const payForExtraHoursRequest = async (viewer, requestId, method) => {
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  if (method !== "WALLET") {
    throw httpError(400, "Choose the wallet for this payment endpoint.");
  }

  const session = await mongoose.startSession();
  const transactionReference = `WALLET-${randomUUID()}`;
  let outcome;
  let studentObjectId;
  let financialRecordId;
  try {
    await session.withTransaction(async () => {
      const student = await getActiveAdvisingStudent(viewer, session);
      const request = await ExtraHoursRequest.findOne({ _id: requestId, student: student._id })
        .session(session);
      if (!request) throw httpError(404, "Extra-hours request not found.");
      if (hasPendingGatewayAttempt(request)) throw httpError(409, PENDING_GATEWAY_MESSAGE);
      // Requirement 91 (E91): after a cancelled or failed gateway attempt the
      // request is still awaiting a payment choice, so the wallet may settle it.
      if (request.requestStatus !== "OPEN" || request.decisionStatus !== "APPROVED" || request.settlementIntent !== "PAY_NOW" ||
          (request.settlementStatus !== "AWAITING_PAYMENT_CHOICE" && !isRetryableGatewayRequest(request))) {
        throw httpError(409, "This request is not approved and awaiting a pay-now settlement.");
      }
      await assertNoSettledDuplicateRequest(request, session);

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
      const updatedStudent = await Student.findOneAndUpdate(
        { _id: student._id, studentType: "ADVISING", walletBalance: { $gte: amount } },
        { $inc: { walletBalance: -amount } },
        { session, new: true, runValidators: true }
      );
      if (!updatedStudent) {
        throw httpError(402, "Your wallet balance is not enough to pay this request.");
      }
      const walletBalance = updatedStudent.walletBalance;

      const requestUpdate = await ExtraHoursRequest.updateOne(
        {
          _id: request._id,
          student: student._id,
          requestStatus: "OPEN",
          decisionStatus: "APPROVED",
          settlementStatus: request.settlementStatus,
          settlementIntent: "PAY_NOW",
          paymentAttempts: { $size: request.paymentAttempts.length,
            $not: { $elemMatch: { method: "GATEWAY", status: "PENDING" } } },
        },
        {
          $set: { settlementStatus: "PAID", settlementOption: method },
          $push: { paymentAttempts: { method, status: "SUCCESS", transactionReference, attemptedAt: now } },
          $inc: { __v: 1 },
        },
        { session, runValidators: true }
      );
      if (requestUpdate.modifiedCount !== 1) {
        throw httpError(409, "This request was already settled. Refresh your requests and try again.");
      }

      const walletTransaction = new WalletTransaction({
        student: student._id,
        type: "PAYMENT_DEBIT",
        amount,
        balanceAfterTransaction: walletBalance,
        extraHoursRequest: request._id,
        reference: transactionReference,
        description: "Extra-hours request payment",
        transactionDate: now,
      });
      await walletTransaction.save({ session });

      const financialRecord = new FinancialRecord({
        student: student._id,
        extraHoursRequest: request._id,
        recordType: "CHARGE",
        amount,
        settlementOption: method,
        transactionReference,
        status: "PAID",
        relevantDate: now,
        createdBy: viewer.id,
      });
      await financialRecord.save({ session });
      studentObjectId = student._id;
      financialRecordId = financialRecord._id;

      outcome = {
        requestId: String(request._id),
        status: "PAID",
        method,
        amount,
        transactionReference,
        walletBalance,
      };
    });
    if (outcome) {
      await notifyRequestAdvisor({ actorUserId: viewer.id, requestId: outcome.requestId,
        type: "EXTRA_HOURS_PAID", title: "Extra-hours request paid",
        message: "The student paid the approved extra-hours request." });
      try {
        await notifyStudentOnPayment({
          studentUserId: viewer.id,
          studentObjectId,
          amount: outcome.amount,
          transactionReference: outcome.transactionReference,
          recordId: financialRecordId,
        });
      } catch (err) {
        console.error("Failed to notify student on wallet payment:", err);
      }
    }
    return outcome;
  } finally {
    await session.endSession();
  }
};

module.exports = { payForExtraHoursRequest };
