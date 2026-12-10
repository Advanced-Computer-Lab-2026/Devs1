import api from "./axios";

export const downloadCvDraftPdf = (draftId) =>
  api.get(`/api/cv-drafts/me/${encodeURIComponent(draftId)}/pdf`, { responseType: "blob" });

export const downloadCvDraftDocument = (draftId) =>
  api.get(`/api/cv-drafts/me/${encodeURIComponent(draftId)}/document`, { responseType: "blob" });

export const getCvPdfErrorMessage = async (error, fallback) => {
  const data = error.response?.data;
  if (!error.response) return "Unable to connect to the server. Please try again.";
  if (data instanceof Blob) {
    try {
      const body = JSON.parse(await data.text());
      return body.message || fallback;
    } catch { return fallback; }
  }
  return data?.message || fallback;
};
