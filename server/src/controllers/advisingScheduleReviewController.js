const { getScheduleReviewReadiness, markAdvisingScheduleReady } = require("../services/advisingScheduleReviewService");

const respondWithError = (res, error, fallback) => {
  if (!error.statusCode) console.error(`${fallback}:`, error);
  res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : `${fallback}.`,
    ...(error.statusCode && error.details ? error.details : {}),
  });
};

// Requirement 80: expose current blockers without changing the draft.
const getReviewReadiness = async (req, res) => {
  try {
    res.status(200).json(await getScheduleReviewReadiness(req.user, req.params.studentId));
  } catch (error) {
    respondWithError(res, error, "Unable to check whether the schedule is ready for review");
  }
};

// Requirement 80: the service rechecks the draft before granting student access.
const markReadyForReview = async (req, res) => {
  try {
    res.status(200).json(await markAdvisingScheduleReady(req.user, req.params.studentId, req.body));
  } catch (error) {
    respondWithError(res, error, "Unable to mark the schedule ready for review");
  }
};

module.exports = { getReviewReadiness, markReadyForReview };
