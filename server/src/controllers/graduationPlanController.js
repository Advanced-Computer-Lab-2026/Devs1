const { getMyAcceptedGraduationPlans } = require("../services/graduationPlanService");

// Requirement 114: only the authenticated student's accepted plan projection.
const listMyAcceptedGraduationPlans = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getMyAcceptedGraduationPlans(req.user, req.validated.query));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load accepted graduation plans:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load your accepted graduation plans.",
    });
  }
};

module.exports = { listMyAcceptedGraduationPlans };
