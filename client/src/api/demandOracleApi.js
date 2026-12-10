import api from "./axios";

export const getDemandForecast = () => api.get("/api/demand-oracle/forecast");

export const getDemandRecommendations = (level) =>
  api.get("/api/demand-oracle/recommendations", { params: { level } });

// What-if (step 5): only the changes that are set are sent.
export const getDemandWhatIf = (params) => api.get("/api/demand-oracle/what-if", { params });

export const getDemandBacktest = () => api.get("/api/demand-oracle/backtest");

export const getDemandOracleErrorMessage = (error, fallback) =>
  error.response?.data?.message ||
  (error.response ? fallback : "Unable to connect to the server. Please try again.");
