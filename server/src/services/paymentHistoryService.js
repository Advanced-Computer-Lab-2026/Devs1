const Student = require("../models/Student");
const User = require("../models/User");
const FinancialRecord = require("../models/FinancialRecord");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const requestSummary = (request) => request ? {
  id: String(request._id),
  academicTerm: request.academicTerm ? {
    academicYear: request.academicTerm.academicYear,
    season: request.academicTerm.season,
  } : null,
} : null;

const getMyPaymentHistory = async (viewer) => {
  if (viewer?.role !== "STUDENT") {
    throw httpError(403, "Payment history is available to advising students only.");
  }
  const user = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Student account is required.");
  }
  const student = await Student.findOne({ user: user._id }).select("_id studentType").lean();
  if (!student) throw httpError(404, "No student profile is linked to this account.");
  if (student.studentType !== "ADVISING") {
    throw httpError(403, "Payment history is available to advising students only.");
  }

  const [payments, deferredRequests] = await Promise.all([
    FinancialRecord.find({
      student: student._id,
      recordType: { $in: ["CHARGE", "REFUND", "REVERSAL"] },
      settlementOption: { $in: ["WALLET", "GATEWAY"] },
    })
      .select("extraHoursRequest recordType amount settlementOption status relevantDate transactionReference")
      .populate({
        path: "extraHoursRequest",
        match: { student: student._id },
        select: "academicTerm",
        populate: { path: "academicTerm", select: "academicYear season" },
      })
      .sort({ relevantDate: -1, _id: -1 })
      .lean(),
    // The embedded charge owns its lifecycle status (including Removed and Settled).
    // Do not filter by request/decision status: withdrawn requests still have history.
    ExtraHoursRequest.find({
      student: student._id,
      "deferredCharge.status": { $in: ["OUTSTANDING", "REMOVED", "SETTLED"] },
    })
      .select("academicTerm deferredCharge")
      .populate("academicTerm", "academicYear season")
      .sort({ "deferredCharge.confirmedAt": -1, _id: -1 })
      .lean(),
  ]);

  return {
    payments: payments.map((record) => ({
      id: String(record._id),
      recordType: record.recordType,
      amount: record.amount,
      settlementOption: record.settlementOption,
      status: record.status,
      date: record.relevantDate,
      reference: record.transactionReference || null,
      relatedRequest: requestSummary(record.extraHoursRequest),
    })),
    deferredCharges: deferredRequests.map((request) => ({
      id: String(request._id),
      amount: request.deferredCharge.amount ?? null,
      settlementOption: "DEFERRED",
      status: request.deferredCharge.status,
      date: request.deferredCharge.confirmedAt || null,
      reference: request.deferredCharge.installmentReference || null,
      relatedRequest: requestSummary(request),
    })),
  };
};

module.exports = { getMyPaymentHistory };
