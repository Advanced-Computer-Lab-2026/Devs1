// Demand Oracle (Sprint 3 extra feature, Administrator only). Read-only: it loads the
// data with bulk queries and computes the forecast on demand; nothing is stored.

const { loadForecastDataset, loadBacktestDataset } = require("./demandOracle/dataset");
const { forecastDemand } = require("./demandOracle/forecast");
const { backtestForecast } = require("./demandOracle/backtest");
const { recommendGroups } = require("./demandOracle/capacity");
const { suggestSlots } = require("./demandOracle/slots");
const { compareScenario } = require("./demandOracle/simulate");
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
    level,
  });
  // Step 4: a suggested clash-free day and time for every group to add.
  return {
    ...suggestSlots({ recommendation, forecast, targetOfferings: dataset.offerings, slotPairs: SLOT_TIME_PAIRS }),
    generatedAt: new Date(),
  };
};

// Step 5: what-if. The data is loaded once; the forecast and group counts run on it as
// it is and again with the Administrator's changes, and the results are compared.
const getWhatIf = async ({ level, passRateChange = 0, lectureSize, tutorialSize, labSize, referenceDate = new Date() } = {}) => {
  const dataset = await loadForecastDataset({ referenceDate, includePastOfferings: true });
  const groupSizes = Object.fromEntries(
    [["LECTURE", lectureSize], ["TUTORIAL", tutorialSize], ["LAB", labSize]].filter(([, size]) => size)
  );
  const run = (forecast, sizes) => ({
    forecast,
    recommendation: recommendGroups({
      forecast, targetOfferings: dataset.offerings, pastOfferings: dataset.pastOfferings, level, groupSizes: sizes,
    }),
  });
  const baselineForecast = forecastDemand(dataset);
  // A group-size-only scenario has the same forecast, so it is not computed twice.
  const scenarioForecast = passRateChange ? forecastDemand(dataset, { passRateChange }) : baselineForecast;
  return {
    ...compareScenario({
      baseline: run(baselineForecast, {}),
      scenario: run(scenarioForecast, groupSizes),
      changes: { passRateChange, groupSizes },
    }),
    generatedAt: new Date(),
  };
};

module.exports = { getNextTermForecast, getBacktest, getGroupRecommendations, getWhatIf };
