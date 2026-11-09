const { getMyExitExamRequests } = require("../services/exitExamRequestService");

// Requirement 115: read only the signed-in advising student's request history.
const listMyExitExamRequests = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.status(200).json(await getMyExitExamRequests(req.user, req.validated.query));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load exit-exam requests:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load your exit-exam requests.",
    });
  }
};

module.exports = { listMyExitExamRequests };
