const mongoose = require("mongoose");
const FinancialRecord = require("../models/FinancialRecord");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Installment = require("../models/Installment");

const NO_INSTALLMENT_REFERENCE = { $in: [null, ""] };

const attachPendingDeferredCharges = async (installmentId, session) => {
  const now = new Date();
  const installment = await Installment.findOne({ _id: installmentId, dueDate: { $gt: now } }).session(session);
  if (!installment) return null;

  const pendingRecords = await FinancialRecord.find({
    student: installment.student,
    recordType: "DEFERRED_CHARGE",
    settlementOption: "DEFERRED",
    status: "OUTSTANDING",
    deferredChargeReference: NO_INSTALLMENT_REFERENCE,
  }).sort({ relevantDate: 1, _id: 1 }).session(session);

  let attached = 0;
  for (const record of pendingRecords) {
    const claimed = await FinancialRecord.findOneAndUpdate({
      _id: record._id,
      student: installment.student,
      recordType: "DEFERRED_CHARGE",
      settlementOption: "DEFERRED",
      status: "OUTSTANDING",
      deferredChargeReference: NO_INSTALLMENT_REFERENCE,
    }, {
      $set: { deferredChargeReference: installment.reference },
    }, { returnDocument: "after", session, runValidators: true });
    if (!claimed) continue;

    const requestUpdate = await ExtraHoursRequest.updateOne({
      _id: record.extraHoursRequest,
      student: installment.student,
      requestStatus: "OPEN",
      decisionStatus: "APPROVED",
      settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT",
      "deferredCharge.status": "OUTSTANDING",
      "deferredCharge.amount": record.amount,
      "deferredCharge.installmentReference": NO_INSTALLMENT_REFERENCE,
    }, {
      $set: { "deferredCharge.installmentReference": installment.reference },
      $inc: { __v: 1 },
    }, { session, runValidators: true });
    if (requestUpdate.modifiedCount !== 1) {
      throw new Error(`Unable to link deferred charge ${record._id} to its extra-hours request.`);
    }

    installment.deferredCharges.push({
      financialRecord: record._id,
      extraHoursRequest: record.extraHoursRequest,
      amount: record.amount,
      addedAt: record.relevantDate || now,
    });
    attached += 1;
  }

  if (attached) await installment.save({ session, runValidators: true });
  return attached ? installment : null;
};

const assignPendingDeferredCharges = async (studentId, existingSession = null) => {
  const assign = async (session) => {
    const installment = await Installment.findOne({ student: studentId, dueDate: { $gt: new Date() } })
      .sort({ dueDate: 1, _id: 1 })
      .select("_id")
      .session(session)
      .lean();
    return installment ? attachPendingDeferredCharges(installment._id, session) : null;
  };

  if (existingSession?.inTransaction()) return assign(existingSession);

  const session = await mongoose.startSession();
  let linkedInstallment = null;
  try {
    await session.withTransaction(async () => {
      linkedInstallment = await assign(session);
    });
  } finally {
    await session.endSession();
  }
  return linkedInstallment;
};

module.exports = { attachPendingDeferredCharges, assignPendingDeferredCharges };
