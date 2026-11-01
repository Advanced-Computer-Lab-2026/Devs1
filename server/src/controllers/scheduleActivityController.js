const {
  ScheduleActivityError,
  listScheduleActivities,
  exportScheduleActivitiesCsv,
} = require("../services/scheduleActivityService");

const respondWithError = (res, error) => {
  if (!(error instanceof ScheduleActivityError)) {
    console.error("Schedule activity request failed:", error);
    return res.status(500).json({ message: "Something went wrong." });
  }
  return res.status(error.status).json({ message: error.message });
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

module.exports = {
  list,
  exportCsv,
};

