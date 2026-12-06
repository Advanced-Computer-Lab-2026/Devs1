// Demand Oracle (Sprint 3 extra feature, Administrator only). Read-only: it loads the
// data with bulk queries and computes the forecast on demand; nothing is stored.

const { loadForecastDataset } = require("./demandOracle/dataset");
const { forecastDemand } = require("./demandOracle/forecast");

const getNextTermForecast = async ({ referenceDate = new Date() } = {}) => {
  const dataset = await loadForecastDataset({ referenceDate });
  return { ...forecastDemand(dataset), generatedAt: new Date() };
};

module.exports = { getNextTermForecast };
