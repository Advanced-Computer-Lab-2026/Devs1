// Demand Oracle (Sprint 3 extra feature, Administrator only). Read-only: it loads the
// data with bulk queries and computes the forecast on demand; nothing is stored.

const { loadForecastDataset, loadBacktestDataset } = require("./demandOracle/dataset");
const { forecastDemand } = require("./demandOracle/forecast");
const { backtestForecast } = require("./demandOracle/backtest");

const getNextTermForecast = async ({ referenceDate = new Date() } = {}) => {
  const dataset = await loadForecastDataset({ referenceDate });
  return { ...forecastDemand(dataset), generatedAt: new Date() };
};

// Step 2: how accurate the forecast would have been in every past term with results.
const getBacktest = async ({ referenceDate = new Date() } = {}) => {
  const dataset = await loadBacktestDataset({ referenceDate });
  return { ...backtestForecast(dataset), generatedAt: new Date() };
};

module.exports = { getNextTermForecast, getBacktest };
