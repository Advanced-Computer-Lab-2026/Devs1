const {
  getMyAcceptedGraduationPlans,
  getGraduationPlanBuilder,
  saveGraduationPlan,
} = require("../services/graduationPlanService");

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

const getBuilder = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getGraduationPlanBuilder(req.user, req.params.studentId));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load graduation-plan builder:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the graduation-plan builder.",
    });
  }
};

const saveBuilderPlan = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await saveGraduationPlan(req.user, req.params.studentId, req.validated.body));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to save graduation plan:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the graduation plan.",
    });
  }
};

module.exports = { listMyAcceptedGraduationPlans, getBuilder, saveBuilderPlan };
