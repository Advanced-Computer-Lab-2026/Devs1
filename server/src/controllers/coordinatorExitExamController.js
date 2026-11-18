const { decideCoordinatorExitExamRequest } = require("../services/coordinatorExitExamService");

const decideExitExamRequest = async (req, res) => {
  try {
    const decision = await decideCoordinatorExitExamRequest(req.user, req.params.requestId, req.validated.body);
    res.status(200).json({
      message: decision.status === "APPROVED" ? "Exit-exam request approved." : "Exit-exam request rejected.",
      decision,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to decide exit-exam request:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the exit-exam decision.",
    });
  }
};

module.exports = { decideExitExamRequest };
