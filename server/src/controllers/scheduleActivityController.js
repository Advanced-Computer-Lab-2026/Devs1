const { listScheduleHistory, getStudentScheduleHistory } = require("../services/scheduleActivityService");

const respondWithError = (res, error) => {
  if (!error.statusCode) console.error("Failed to load the schedule history:", error);
  res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : "Unable to load the schedule history.",
  });
};

// Requirement 123: all advising students' processing and reopening history.
const getScheduleHistory = async (req, res) => {
  try {
    res.status(200).json(await listScheduleHistory());
  } catch (error) {
    respondWithError(res, error);
  }
};

// Requirement 123: one advising student's history.
const getStudentHistory = async (req, res) => {
  try {
    res.status(200).json(await getStudentScheduleHistory(req.params.studentId));
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = { getScheduleHistory, getStudentHistory };
