const { httpError, config } = require("./calendarSecurity");

const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_URL = "https://www.googleapis.com/calendar/v3";

const jsonRequest = async (url, options) => {
  let response;
  try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000), redirect: "error" }); }
  catch { throw httpError(502, "Google Calendar could not be reached. Please try again."); }
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = httpError(502, "Google Calendar could not complete the request. Please retry or reconnect your calendar.");
    error.providerStatus = response.status;
    error.invalidGrant = data.error === "invalid_grant";
    throw error;
  }
  return data;
};
const token = (body) => {
  const settings = config();
  return jsonRequest(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, client_id: settings.clientId, client_secret: settings.clientSecret }) });
};
const api = (accessToken, method, path, body) => jsonRequest(`${API_URL}${path}`, {
  method, headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const revoke = async (refreshToken) => {
  try {
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(15000), redirect: "error",
    });
    return response.ok || response.status === 400;
  } catch { return false; }
};

module.exports = { SCOPE, token, api, revoke };
