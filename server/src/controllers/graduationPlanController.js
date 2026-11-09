const {
  getMyAcceptedGraduationPlans,
  getGraduationPlanBuilder,
  saveGraduationPlan,
  requestGraduationExitExam,
  getMyAdvisorGraduationPlans,
  getMyAdvisorSubmittedPlan,
  deleteMyDraftGraduationPlan,
  getCoordinatorGraduationPlans,
  getCoordinatorGraduationPlan,
  decideCoordinatorGraduationPlan,
  decideCoordinatorGraduationExitExam,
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

const createExitExamRequest = async (req, res) => {
  try {
    const request = await requestGraduationExitExam(req.user, req.params.studentId, req.validated.body);
    res.status(201).json(request);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to request graduation exit exam:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to submit the exit exam request.",
    });
  }
};

const listMyAdvisorPlans = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getMyAdvisorGraduationPlans(req.user));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load Advisor graduation plans:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load your graduation plans.",
    });
  }
};

const getAdvisorPlanDetail = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getMyAdvisorSubmittedPlan(req.user, req.params.planId));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load submitted graduation plan:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the submitted graduation plan.",
    });
  }
};

const deleteDraft = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await deleteMyDraftGraduationPlan(req.user, req.params.planId));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to delete graduation draft:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to delete the graduation draft.",
    });
  }
};

const listCoordinatorPlans = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getCoordinatorGraduationPlans(req.validated.query));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load Coordinator graduation plans:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load submitted graduation plans.",
    });
  }
};

const getCoordinatorPlan = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getCoordinatorGraduationPlan(req.params.planId));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load Coordinator graduation plan:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the submitted graduation plan.",
    });
  }
};

const decideCoordinatorPlan = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await decideCoordinatorGraduationPlan(req.user, req.params.planId, req.validated.body));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to decide Coordinator graduation plan:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the graduation-plan decision.",
    });
  }
};

const decideCoordinatorExitExam = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await decideCoordinatorGraduationExitExam(req.user, req.params.planId, req.validated.body));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to decide graduation plan exit exam:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the exit exam decision.",
    });
  }
};

module.exports = {
  listMyAcceptedGraduationPlans,
  getBuilder,
  saveBuilderPlan,
  createExitExamRequest,
  listMyAdvisorPlans,
  getAdvisorPlanDetail,
  deleteDraft,
  listCoordinatorPlans,
  getCoordinatorPlan,
  decideCoordinatorPlan,
  decideCoordinatorExitExam,
};
