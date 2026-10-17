const Advisor = require("../models/Advisor");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const User = require("../models/User");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Requirement 86: apply the request filters before loading the display data.
const getExtraHoursRequests = async (filters = {}) => {
  const query = {};

  if (filters.requestingAdvisor) {
    const expression = new RegExp(escapeRegex(filters.requestingAdvisor), "i");
    const advisorUsers = await User.find({
      role: "ADVISOR",
      $or: [{ fullName: expression }, { email: expression }],
    }).select("_id").lean();
    const advisorIds = advisorUsers.length
      ? await Advisor.find({ user: { $in: advisorUsers.map((user) => user._id) } }).distinct("_id")
      : [];
    query.requestingAdvisor = { $in: advisorIds };
  }

  if (filters.decisionStatus) query.decisionStatus = filters.decisionStatus;

  if (filters.settlementOption === "NOT_SELECTED") {
    query.$or = [
      { settlementOption: { $exists: false } },
      { settlementOption: null },
    ];
  } else if (filters.settlementOption) {
    query.settlementOption = filters.settlementOption;
  }

  if (filters.settlementStatus) query.settlementStatus = filters.settlementStatus;

  const rows = await ExtraHoursRequest.find(query)
    .sort({ submittedAt: -1, _id: -1 })
    .populate({
      path: "student",
      select: "studentId user",
      populate: { path: "user", select: "fullName" },
    })
    .populate({
      path: "requestingAdvisor",
      populate: { path: "user", select: "fullName email" },
    })
    .populate({ path: "academicTerm", select: "academicYear season" })
    .populate({ path: "requestedItems.course", select: "code name creditHours" })
    .lean();

  return rows.map((request) => ({
    id: String(request._id),
    student: request.student ? {
      studentId: request.student.studentId,
      fullName: request.student.user?.fullName || "Unknown student",
    } : null,
    requestingAdvisor: request.requestingAdvisor ? {
      fullName: request.requestingAdvisor.user?.fullName || "Unknown Advisor",
      email: request.requestingAdvisor.user?.email || "",
    } : null,
    academicTerm: request.academicTerm ? {
      academicYear: request.academicTerm.academicYear,
      season: request.academicTerm.season,
    } : null,
    requestedItems: (request.requestedItems || []).map((item) => ({
      courseCode: item.course?.code || "Course unavailable",
      courseName: item.course?.name || "",
      requestedHours: item.requestedHours,
      pricingCategory: item.pricingCategory,
      pricePerHour: item.pricePerHour,
      subtotal: item.subtotal,
    })),
    totalRequestedHours: request.totalRequestedHours,
    totalCost: request.totalCost,
    eligibility: request.eligibilitySnapshot ? {
      academicStanding: request.eligibilitySnapshot.academicStanding || "",
      probationStudent: request.eligibilitySnapshot.probationStudent,
      graduatingWithinOneYear: request.eligibilitySnapshot.graduatingWithinOneYear,
      currentCreditHours: request.eligibilitySnapshot.currentCreditHours,
      resultingCreditHours: request.eligibilitySnapshot.resultingCreditHours,
      maximumCreditHours: request.eligibilitySnapshot.maximumCreditHours,
      eligible: request.eligibilitySnapshot.eligible,
      reasons: request.eligibilitySnapshot.reasons || [],
    } : null,
    decisionStatus: request.decisionStatus,
    decisionNote: request.decisionNote || "",
    settlementOption: request.settlementOption || null,
    settlementStatus: request.settlementStatus,
    submittedAt: request.submittedAt,
  }));
};

module.exports = { getExtraHoursRequests };
