import api from "./axios";

export const getDemandForecast = () => api.get("/api/demand-oracle/forecast");

export const getDemandRecommendations = (level) =>
  api.get("/api/demand-oracle/recommendations", { params: { level } });

export const getDemandBacktest = () => api.get("/api/demand-oracle/backtest");

export const getDemandOracleErrorMessage = (error, fallback) =>
  error.response?.data?.message ||
  (error.response ? fallback : "Unable to connect to the server. Please try again.");
