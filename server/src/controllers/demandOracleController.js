const service = require("../services/demandOracleService");

const respondWithError = (res, error) => {
  if (!error.statusCode) console.error("Demand Oracle request failed:", error);
  res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : "Unable to compute the demand figures. Please try again.",
  });
};

// Every endpoint computes a read-only result and returns it as JSON.
const handle = (compute) => async (req, res) => {
  try {
    res.json(await compute(req));
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = {
  getForecast: handle(() => service.getNextTermForecast()),
  getBacktest: handle(() => service.getBacktest()),
  getGroupRecommendations: handle((req) => service.getGroupRecommendations({ level: req.validated.query.level })),
  getWhatIf: handle((req) => service.getWhatIf(req.validated.query)),
};
