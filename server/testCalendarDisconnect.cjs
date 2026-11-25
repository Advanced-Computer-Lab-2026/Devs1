const assert = require("node:assert/strict");
const stub = (path, exports) => {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
const query = (value) => ({ select() { return this; }, lean: async () => value });
let connection, calls, deletionError, revokeResult, expiredOnce;
const viewer = { id: "0123456789abcdef01234567", role: "STUDENT" };
stub("./src/models/User", { findOne: () => query({ _id: viewer.id }) });
stub("./src/models/Student", { findOne: () => query({ _id: "student" }) });
stub("./src/models/CalendarConnection", {
  exists: async () => true,
  findOneAndUpdate: () => ({ select: async () => connection }),
  updateOne: async (filter, update, options) => {
    assert.equal(options.runValidators, true);
    calls.push({ update });
    for (const key of Object.keys(update.$unset || {})) delete connection[key];
    Object.assign(connection, update.$set || {});
  },
});
stub("./src/models/CalendarOAuthState", { deleteMany: async () => calls.push("states cleared") });
stub("./src/services/scheduleService", {});
stub("./src/services/academicTermService", {});
stub("./src/services/calendarSecurity", {
  decrypt: (value) => value, secret: () => "lock", hash: () => "hash",
  httpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
});
stub("./src/services/googleCalendarProvider", {
  token: async () => { calls.push("refresh"); return { access_token: "fresh", expires_in: 3600 }; },
  api: async (token, method, path) => {
    assert.equal(method, "DELETE"); assert.equal(path, "/calendars/app%40calendar");
    calls.push("delete");
    if (expiredOnce) { expiredOnce = false; throw { providerStatus: 401 }; }
    if (deletionError) throw { providerStatus: deletionError };
  },
  revoke: async () => { calls.push("revoke"); return revokeResult; },
});
const { disconnectCalendar } = require("./src/services/calendarService");
const reset = () => {
  connection = { _id: "connection", syncOwner: "lock", calendarId: "app@calendar", accessToken: "access", refreshToken: "refresh", tokenExpiresAt: new Date(Date.now() + 3600000), status: "CONNECTED", lastSynchronizedAt: new Date() };
  calls = []; deletionError = null; revokeResult = true; expiredOnce = false;
};
(async () => {
  reset();
  await disconnectCalendar(viewer);
  assert(calls.indexOf("delete") < calls.indexOf("revoke"));
  assert.equal(connection.status, "DISCONNECTED");
  assert.equal(connection.calendarId, undefined);
  assert.equal(connection.accessToken, undefined);
  assert.equal(connection.lastSynchronizedAt, undefined);
  console.log("PASS removes schedule calendar before revocation and clears local credentials");
  reset(); connection.tokenExpiresAt = new Date(0);
  await disconnectCalendar(viewer); assert(calls.indexOf("refresh") < calls.indexOf("delete"));
  reset(); expiredOnce = true;
  await disconnectCalendar(viewer); assert.equal(calls.filter(x => x === "delete").length, 2);
  console.log("PASS expired tokens refresh; 401 deletion retries once");
  for (const status of [404, 410]) {
    reset(); deletionError = status; await disconnectCalendar(viewer);
    assert.equal(connection.status, "DISCONNECTED");
  }
  console.log("PASS already removed calendars allow disconnect");
  reset(); deletionError = 503;
  await assert.rejects(disconnectCalendar(viewer));
  assert(!calls.includes("revoke")); assert.equal(connection.status, "CONNECTED");
  assert.equal(connection.calendarId, "app@calendar");
  reset(); revokeResult = false;
  await assert.rejects(disconnectCalendar(viewer), /could not be revoked/);
  assert.equal(connection.status, "CONNECTED"); assert.equal(connection.calendarId, undefined);
  revokeResult = true; await disconnectCalendar(viewer);
  assert.equal(connection.status, "DISCONNECTED");
  console.log("PASS cleanup and revocation failures preserve retry capability");
  reset(); connection.calendarId = "primary";
  await assert.rejects(disconnectCalendar(viewer), /administrative review/);
  assert(!calls.includes("delete"));
  await assert.rejects(disconnectCalendar({ ...viewer, role: "ADVISOR" }), /students only/);
  console.log("PASS protects primary calendar and rejects staff access");
})().catch(error => { console.error(error); process.exitCode = 1; });
