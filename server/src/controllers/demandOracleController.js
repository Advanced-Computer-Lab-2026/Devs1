const service = require("../services/demandOracleService");

const respondWithError = (res, error) =>
  res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : "Unable to compute the demand figures. Please try again.",
  });

const getForecast = async (_req, res) => {
  try {
    res.json(await service.getNextTermForecast());
  } catch (error) {
    respondWithError(res, error);
  }
};

const getBacktest = async (_req, res) => {
  try {
    res.json(await service.getBacktest());
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = { getForecast, getBacktest };
