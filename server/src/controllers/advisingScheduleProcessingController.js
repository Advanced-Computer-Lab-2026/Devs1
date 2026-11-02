const {
  getScheduleProcessingStatus,
  processAdvisingSchedule,
  reopenAdvisingSchedule,
} = require("../services/advisingScheduleProcessingService");

const respondWithError = (res, error, fallback) => {
  if (!error.statusCode) console.error(`${fallback}:`, error);
  res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : `${fallback}.`,
    ...(error.statusCode && error.details ? error.details : {}),
  });
};

// Requirements 81 and 82: the schedule's state and what blocks processing.
const getProcessingStatus = async (req, res) => {
  try {
    res.status(200).json(await getScheduleProcessingStatus(req.user, req.params.studentId));
  } catch (error) {
    respondWithError(res, error, "Unable to load the schedule processing status");
  }
};

// Requirement 81.
const processSchedule = async (req, res) => {
  try {
    res.status(200).json(await processAdvisingSchedule(req.user, req.params.studentId, req.body));
  } catch (error) {
    respondWithError(res, error, "Unable to process the schedule");
  }
};

// Requirement 82.
const reopenSchedule = async (req, res) => {
  try {
    res.status(200).json(await reopenAdvisingSchedule(req.user, req.params.studentId, req.body));
  } catch (error) {
    respondWithError(res, error, "Unable to reopen the schedule");
  }
};

module.exports = { getProcessingStatus, processSchedule, reopenSchedule };
