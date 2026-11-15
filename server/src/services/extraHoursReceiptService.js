const FinancialRecord = require("../models/FinancialRecord");
const Installment = require("../models/Installment");
const Student = require("../models/Student");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getActiveAdvisingStudent } = require("./extraHoursSettlementChoiceService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const getMyExtraHoursReceipt = async (viewer, requestId) => {
  const profile = await getActiveAdvisingStudent(viewer);
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }

  const [request, student] = await Promise.all([
    ExtraHoursRequest.findOne({ _id: requestId, student: profile._id })
      .populate("academicTerm", "academicYear season")
      .lean(),
    Student.findById(profile._id).select("studentId user").populate("user", "fullName").lean(),
  ]);
  if (!request) throw httpError(404, "Extra-hours request not found for your account.");

  const records = await FinancialRecord.find({ student: profile._id, extraHoursRequest: request._id })
    .sort({ relevantDate: -1, _id: -1 }).lean();
  const paidRecord = records.find((record) => record.recordType === "CHARGE" &&
    ["WALLET", "GATEWAY"].includes(record.settlementOption) &&
    ["PAID", "REFUNDED"].includes(record.status) && record.transactionReference &&
    record.amount === request.totalCost && (!request.settlementOption || record.settlementOption === request.settlementOption));
  const deferredRecord = records.find((record) => record.recordType === "DEFERRED_CHARGE" &&
    record.settlementOption === "DEFERRED");

  const deferredData = request.deferredCharge || {};
  const hasDeferredDetails = Boolean(deferredRecord &&
    (deferredData.confirmedAt || deferredData.installmentReference || deferredRecord.deferredChargeReference));
  const deferredIsCurrentOrHistorical = request.settlementOption === "DEFERRED" ||
    request.settlementStatus === "DEFERRED_TO_NEXT_INSTALLMENT" ||
    (deferredData.confirmedAt && deferredData.status) ||
    (request.settlementStatus === "CANCELLED" && deferredData.status === "REMOVED");

  const studentDetails = student ? {
    fullName: student.user?.fullName || "Advising Student",
    studentId: student.studentId,
  } : null;
  const base = {
    requestId: String(request._id),
    student: studentDetails,
    academicTerm: request.academicTerm ? {
      academicYear: request.academicTerm.academicYear,
      season: request.academicTerm.season,
    } : null,
    amount: request.totalCost,
    requestStatus: request.requestStatus,
    decisionStatus: request.decisionStatus,
    settlementStatus: request.settlementStatus,
  };

  if (deferredIsCurrentOrHistorical && hasDeferredDetails) {
    if ((deferredData.amount != null && deferredData.amount !== deferredRecord.amount) ||
        (deferredData.installmentReference && deferredRecord.deferredChargeReference &&
          deferredData.installmentReference !== deferredRecord.deferredChargeReference)) {
      throw httpError(409, "The deferred confirmation does not match its financial record.");
    }
    const installmentReference = deferredData.installmentReference || deferredRecord.deferredChargeReference || null;
    const amountDue = deferredData.amount ?? deferredRecord.amount ?? request.totalCost;
    const confirmedAt = deferredData.confirmedAt || deferredRecord.relevantDate || null;
    if (!Number.isSafeInteger(amountDue) || amountDue <= 0 ||
        amountDue !== request.totalCost || !confirmedAt) {
      throw httpError(409, "The deferred confirmation is missing its amount due or confirmation date.");
    }
    const installmentDocument = installmentReference
      ? await Installment.findOne({ student: profile._id, reference: installmentReference })
        .select("reference dueDate deferredCharges").lean()
      : null;
    if (installmentReference) {
      const linkedCharge = installmentDocument?.deferredCharges?.find((charge) =>
        String(charge.extraHoursRequest) === String(request._id) && String(charge.financialRecord) === String(deferredRecord._id));
      if (!installmentDocument || !linkedCharge) {
        throw httpError(409, "The related installment does not contain this deferred charge.");
      }
      if (linkedCharge.amount !== amountDue) {
        throw httpError(409, "The installment amount does not match the deferred financial record.");
      }
    }
    if (deferredRecord.amount !== amountDue) {
      throw httpError(409, "The installment amount does not match the deferred financial record.");
    }
    if ((installmentDocument && Number.isNaN(new Date(installmentDocument.dueDate).getTime())) ||
        Number.isNaN(new Date(confirmedAt).getTime())) {
      throw httpError(409, "The related installment or confirmation date is incomplete.");
    }
    return {
      ...base,
      documentType: "DEFERRED_PAYMENT_CONFIRMATION",
      title: "Deferred-Payment Confirmation",
      amount: amountDue,
      amountDue,
      installment: installmentDocument ? {
        reference: installmentDocument.reference,
        dueDate: installmentDocument.dueDate,
      } : null,
      pendingInstallmentAssignment: !installmentDocument,
      confirmedAt,
      deferredChargeStatus: deferredData.status || deferredRecord.status,
      settlementOption: "DEFERRED",
    };
  }

  if (paidRecord && ["PAID", "REFUNDED"].includes(request.settlementStatus)) {
    return {
      ...base,
      documentType: "PAYMENT_RECEIPT",
      title: "Extra-Hours Payment Receipt",
      amount: paidRecord.amount,
      paymentMethod: paidRecord.settlementOption,
      transactionReference: paidRecord.transactionReference,
      paidAt: paidRecord.relevantDate,
      paymentRecordStatus: paidRecord.status,
      settlementOption: paidRecord.settlementOption,
    };
  }

  throw httpError(409, "This request has no confirmed payment receipt or deferred-payment confirmation.");
};

module.exports = { getMyExtraHoursReceipt };
