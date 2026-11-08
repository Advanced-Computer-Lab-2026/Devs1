const {
  ScheduleActivityError,
  listScheduleActivities,
  exportScheduleActivitiesCsv,
  listScheduleHistory,
  getStudentScheduleHistory,
} = require("../services/scheduleActivityService");

const respondWithError = (res, error) => {
  if (error instanceof ScheduleActivityError) {
    return res.status(error.status).json({ message: error.message });
  }
  if (!error.statusCode) console.error("Schedule activity request failed:", error);
  return res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : "Unable to load the schedule history.",
  });
};

const list = async (req, res) => {
  try {
    const params = {
      ...(req.validated?.query || req.query || {}),
    };
    const result = await listScheduleActivities(params);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const exportCsv = async (req, res) => {
  try {
    const params = {
      ...(req.validated?.query || req.query || {}),
    };
    const { csv } = await exportScheduleActivitiesCsv(params);

    const filename = `schedule-activity-history-${new Date().toISOString().slice(0, 10)}.csv`;

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  } catch (error) {
    respondWithError(res, error);
  }
};

// Requirement 123: all advising students' processing and reopening history.
const getScheduleHistory = async (req, res) => {
  try {
    res.status(200).json(await listScheduleHistory(req.validated?.query || req.query));
  } catch (error) {
    respondWithError(res, error);
  }
};

// Requirement 123: one advising student's history.
const getStudentHistory = async (req, res) => {
  try {
    res.status(200).json(await getStudentScheduleHistory(req.params.studentId, req.validated?.query || req.query));
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = {
  list,
  exportCsv,
  getScheduleHistory,
  getStudentHistory,
};
