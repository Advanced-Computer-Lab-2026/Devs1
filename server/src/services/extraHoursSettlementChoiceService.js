const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Student = require("../models/Student");
const User = require("../models/User");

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

  const updated = await ExtraHoursRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: student._id,
      requestStatus: "OPEN",
      decisionStatus: "APPROVED",
      settlementStatus: "AWAITING_PAYMENT_CHOICE",
    },
    { $set: { settlementIntent } },
    { new: true, runValidators: true }
  )
    .populate("academicTerm", "academicYear season")
    .populate("requestedItems.course", "code name")
    .lean();

  if (updated) return toChoiceRequest(updated);

  const ownedRequest = await ExtraHoursRequest.exists({ _id: requestId, student: student._id });
  if (!ownedRequest) throw httpError(404, "Extra-hours request not found.");
  throw httpError(409, "This request is no longer awaiting a settlement choice.");
};

module.exports = {
  getActiveAdvisingStudent,
  getMyExtraHoursRequestsAwaitingChoice,
  getMyExtraHoursRequestForCheckout,
  chooseExtraHoursSettlementIntent,
};
