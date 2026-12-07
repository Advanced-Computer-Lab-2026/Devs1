// Demand Oracle (Sprint 3 extra feature, Administrator only). Read-only: it loads the
// data with bulk queries and computes the forecast on demand; nothing is stored.

const { loadForecastDataset, loadBacktestDataset } = require("./demandOracle/dataset");
const { forecastDemand, compareTerms } = require("./demandOracle/forecast");
const { backtestForecast } = require("./demandOracle/backtest");
const { recommendGroups } = require("./demandOracle/capacity");
const { suggestSlots } = require("./demandOracle/slots");
const { SLOT_TIME_PAIRS } = require("../constants/slotTimes");

const getNextTermForecast = async ({ referenceDate = new Date() } = {}) => {
  const dataset = await loadForecastDataset({ referenceDate });
  return { ...forecastDemand(dataset), generatedAt: new Date() };
};

// Step 2: how accurate the forecast would have been in every past term with results.
const getBacktest = async ({ referenceDate = new Date() } = {}) => {
  const dataset = await loadBacktestDataset({ referenceDate });
  return { ...backtestForecast(dataset), generatedAt: new Date() };
};

// Step 3: groups to offer next term at the Administrator's caution level (decision 7).
const getGroupRecommendations = async ({ level, referenceDate = new Date() } = {}) => {
  const dataset = await loadForecastDataset({ referenceDate, includePastOfferings: true });
  const forecast = forecastDemand(dataset);
  const recommendation = recommendGroups({
    forecast,
    targetOfferings: dataset.offerings,
    pastOfferings: dataset.pastOfferings,
    compareTerms,
    level,
  });
  // Step 4: a suggested clash-free day and time for every group to add.
  return {
    ...suggestSlots({ recommendation, forecast, targetOfferings: dataset.offerings, slotPairs: SLOT_TIME_PAIRS }),
    generatedAt: new Date(),
  };
};

module.exports = { getNextTermForecast, getBacktest, getGroupRecommendations };
