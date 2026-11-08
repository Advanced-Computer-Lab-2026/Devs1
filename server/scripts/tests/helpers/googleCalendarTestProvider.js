// Simulates only Google's fixed HTTPS endpoints; no real provider/network calls.
const createGoogleCalendarTestProvider = () => {
  const calendars = new Map();
  const calls = [];
  let counter = 0;
  const state = { fail: false, invalidGrant: false, missingRefresh: false, missingScope: false, lostInsertResponse: false, pause: null, tokenPause: null, pageSize: 2500 };
  const response = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  const fetch = async (address, options = {}) => {
    const url = new URL(address);
    const method = options.method || "GET";
    const body = options.body instanceof URLSearchParams ? Object.fromEntries(options.body) : options.body ? JSON.parse(options.body) : {};
    calls.push({ url: url.toString(), method, body, headers: options.headers });
    if (state.fail) throw new Error("Simulated private provider failure");
    if (url.hostname === "oauth2.googleapis.com" && url.pathname === "/token") {
      if (state.tokenPause) { const pause = state.tokenPause; state.tokenPause = null; await pause(); }
      if (state.invalidGrant) return response(400, { error: "invalid_grant" });
      return response(200, { access_token: "test-access-token", token_type: "Bearer", expires_in: 3600,
        ...(state.missingRefresh ? {} : { refresh_token: "test-refresh-token" }),
        scope: state.missingScope ? "openid" : "https://www.googleapis.com/auth/calendar.app.created" });
    }
    if (url.hostname === "oauth2.googleapis.com" && url.pathname === "/revoke") return response(200, {});
    if (url.hostname !== "www.googleapis.com" || !url.pathname.startsWith("/calendar/v3/")) throw new Error("Unexpected provider endpoint");
    if (options.headers.Authorization !== "Bearer test-access-token") return response(401, {});
    if (state.pause) { const pause = state.pause; state.pause = null; await pause(); }
    const parts = url.pathname.slice("/calendar/v3/".length).split("/").map(decodeURIComponent);
    if (parts.length === 1 && parts[0] === "calendars" && method === "POST") {
      const id = `test-calendar-${++counter}@google.test`;
      calendars.set(id, { ...body, id, events: new Map() });
      return response(200, { id });
    }
    const calendar = calendars.get(parts[1]);
    if (!calendar) return response(404, {});
    if (parts.length === 2) return response(200, { id: calendar.id, summary: calendar.summary });
    if (parts.length === 3 && method === "GET") {
      const scheduleId = url.searchParams.get("privateExtendedProperty")?.split("=")[1];
      const items = [...calendar.events.values()].filter((event) => event.extendedProperties?.private?.devs1Schedule === scheduleId);
      const offset = Number(url.searchParams.get("pageToken") || 0);
      return response(200, { items: items.slice(offset, offset + state.pageSize),
        ...(offset + state.pageSize < items.length ? { nextPageToken: String(offset + state.pageSize) } : {}) });
    }
    if (parts.length === 3 && method === "POST") {
      if (calendar.events.has(body.id)) return response(409, {});
      calendar.events.set(body.id, { ...body });
      if (state.lostInsertResponse) { state.lostInsertResponse = false; throw new Error("Response lost after Google accepted event"); }
      return response(200, body);
    }
    const eventId = parts[3];
    if (!calendar.events.has(eventId)) return response(404, {});
    if (method === "GET") return response(200, calendar.events.get(eventId));
    if (method === "PUT") { calendar.events.set(eventId, { ...body, id: eventId }); return response(200, { ...body, id: eventId }); }
    if (method === "DELETE") { calendar.events.delete(eventId); return response(204, {}); }
    throw new Error("Unexpected provider method");
  };
  return { fetch, calendars, calls, state };
};

module.exports = { createGoogleCalendarTestProvider };
