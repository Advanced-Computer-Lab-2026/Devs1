const { decideMandatoryCourseRemoval } = require("../services/mandatoryCourseRemovalService");

// Requirement 69: only a successful committed decision is returned to the UI.
const decideRemovalRequest = async (req, res) => {
  try {
    const decision = await decideMandatoryCourseRemoval(req.user, req.params.requestId, req.body);
    res.status(200).json({
      message: decision.status === "APPROVED"
        ? "Mandatory-course removal approved. Unprocessed drafts have been updated."
        : "Mandatory-course removal rejected. The course remains mandatory.",
      decision,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to decide mandatory-course removal:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the removal decision.",
    });
  }
};

module.exports = { decideRemovalRequest };
