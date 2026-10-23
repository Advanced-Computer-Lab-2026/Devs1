const {
  getExtraHoursRequests,
  decideExtraHoursRequest: decideExtraHoursRequestService,
} = require("../services/coordinatorExtraHoursService");

// Requirements 85-86: use the normalized Joi query for student search and filters.
const listExtraHoursRequests = async (req, res) => {
  try {
    const requests = await getExtraHoursRequests(req.validated?.query || req.query);
    return res.status(200).json({ requests });
  } catch (error) {
    console.error("Failed to load extra-hours requests:", error);
    return res.status(500).json({ message: "Unable to load extra-hours requests." });
  }
};

// Requirement 87: return only after the decision and audit fields are persisted.
const decideExtraHoursRequest = async (req, res) => {
  try {
    const decision = await decideExtraHoursRequestService(req.user, req.params.requestId, req.body);
    return res.status(200).json({
      message: decision.status === "APPROVED"
        ? "Extra-hours request approved and made available for the student to settle."
        : "Extra-hours request rejected.",
      decision,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to decide extra-hours request:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the extra-hours decision.",
    });
  }
};

module.exports = { listExtraHoursRequests, decideExtraHoursRequest };
