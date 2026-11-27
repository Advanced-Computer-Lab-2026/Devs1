import api from "./axios";

export const listFinancialRecords = (params) => api.get("/api/financial-records", { params });
export const getFinancialAdjustmentCounts = () => api.get("/api/financial-records/adjustment-counts");
export const downloadFinancialRecords = (params) => api.get("/api/financial-records/export.csv", { params, responseType: "blob" });
export const getFinancialRecord = (recordId) => api.get(`/api/financial-records/${encodeURIComponent(recordId)}`);
export const refundFinancialRecord = (recordId, reason) => api.post(`/api/financial-records/${encodeURIComponent(recordId)}/refund`, { reason });
export const cancelDeferredCharge = (recordId, reason) => api.post(`/api/financial-records/${encodeURIComponent(recordId)}/cancel-deferred`, { reason });
