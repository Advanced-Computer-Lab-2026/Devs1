const Student = require("../models/Student");
const WalletTransaction = require("../models/WalletTransaction");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const toRelatedRequest = (extraHoursRequest) => {
  if (!extraHoursRequest) return null;

  const term = extraHoursRequest.academicTerm
    ? {
        academicYear: extraHoursRequest.academicTerm.academicYear,
        season: extraHoursRequest.academicTerm.season,
      }
    : null;

  const courses = (extraHoursRequest.requestedItems || []).map((item) => ({
    code: item.course?.code || "Unknown",
    name: item.course?.name || "",
    requestedHours: item.requestedHours,
  }));

  return {
    id: String(extraHoursRequest._id),
    totalRequestedHours: extraHoursRequest.totalRequestedHours,
    totalCost: extraHoursRequest.totalCost,
    settlementStatus: extraHoursRequest.settlementStatus,
    term,
    courses,
  };
};

const getStudentWallet = async (viewer) => {
  const student = await Student.findOne({ user: viewer.id }).populate(
    "user",
    "fullName email"
  );

  if (!student) {
    throw httpError(404, "No student profile is linked to this account.");
  }

  if (student.studentType !== "ADVISING") {
    throw httpError(403, "Wallet is available to advising students only.");
  }

  const transactions = await WalletTransaction.find({ student: student._id })
    .populate({
      path: "extraHoursRequest",
      select: "academicTerm requestedItems totalRequestedHours totalCost settlementStatus",
      populate: [
        { path: "academicTerm", select: "academicYear season" },
        { path: "requestedItems.course", select: "code name" },
      ],
    })
    .sort({ transactionDate: -1, _id: -1 })
    .lean();

  const rows = transactions.map((tx) => ({
    id: String(tx._id),
    type: tx.type, // "REFUND_CREDIT" or "PAYMENT_DEBIT"
    amount: tx.amount,
    balanceAfterTransaction: tx.balanceAfterTransaction,
    transactionDate: tx.transactionDate,
    reference: tx.reference || null,
    description: tx.description || null,
    relatedRequest: toRelatedRequest(tx.extraHoursRequest),
  }));

  const totalCredits = rows
    .filter((tx) => tx.type === "REFUND_CREDIT")
    .reduce((sum, tx) => sum + tx.amount, 0);

  const totalDebits = rows
    .filter((tx) => tx.type === "PAYMENT_DEBIT")
    .reduce((sum, tx) => sum + tx.amount, 0);

  // Use the latest transaction's resulting balance if transactions exist,
  // otherwise fall back to student.walletBalance (0 by default).
  const walletBalance =
    rows.length > 0 ? rows[0].balanceAfterTransaction : student.walletBalance ?? 0;

  return {
    student: {
      studentId: student.studentId,
      fullName: student.user.fullName,
      email: student.user.email,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    walletBalance,
    totals: {
      totalCredits,
      totalDebits,
      transactionCount: rows.length,
    },
    transactions: rows,
  };
};

module.exports = {
  getStudentWallet,
};