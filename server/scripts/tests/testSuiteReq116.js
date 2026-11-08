const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");
const cors = require("cors");
const express = require("express");
const { startDb, stopDb, buildApp, bearer, seed, createRunner, models } = require("./helpers/slotChangeTestDb");
const CalendarConnection = require("../../src/models/CalendarConnection");
const CalendarOAuthState = require("../../src/models/CalendarOAuthState");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const { buildCalendarEvents } = require("../../src/services/calendarEvents");
const { encrypt, decrypt } = require("../../src/services/calendarSecurity");
const { createGoogleCalendarTestProvider } = require("./helpers/googleCalendarTestProvider");

(async () => {
  const { test, finish } = createRunner("Requirement 116");
  const environment = { GOOGLE_CALENDAR_CLIENT_ID: "test-client-id", GOOGLE_CALENDAR_CLIENT_SECRET: "test-client-secret",
    GOOGLE_CALENDAR_REDIRECT_URI: "http://localhost:5000/api/calendar/google/callback",
    CALENDAR_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"), CLIENT_ORIGIN: "http://localhost:5173" };
  const originals = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const google = createGoogleCalendarTestProvider();
  let releasePause;
  try {
    Object.assign(process.env, environment);
    global.fetch = google.fetch;
    await startDb();
    const app = buildApp();
    const f = await seed({ scheduleStatus: "PROCESSED" });
    await CalendarConnection.syncIndexes(); await CalendarOAuthState.syncIndexes();
    const api = (method, path, viewer = f.viewers.student1, body) => {
      const call = request(app)[method](`/api/calendar${path}`);
      if (viewer) call.set("Authorization", bearer(viewer));
      return body === undefined ? call : call.send(body);
    };
    const begin = async (viewer = f.viewers.student1) => {
      const result = await api("post", "/google/authorize", viewer, {});
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return { response: result, url: new URL(result.body.authorizationUrl), cookie: result.headers["set-cookie"][0].split(";")[0] };
    };
    const complete = (attempt, params = {}) => request(app).get("/api/calendar/google/callback")
      .set("Cookie", attempt.cookie).query({ code: "test-code", state: attempt.url.searchParams.get("state"), ...params });
    const connect = async (viewer = f.viewers.student1) => {
      const attempt = await begin(viewer); const result = await complete(attempt);
      assert.equal(result.status, 303, JSON.stringify(result.body)); return attempt;
    };
    const currentConnection = () => CalendarConnection.findOne({ user: f.viewers.student1.id, provider: "GOOGLE" }).select("+accessToken +refreshToken +syncLockUntil +syncOwner");
    const currentCalendar = async () => google.calendars.get((await currentConnection()).calendarId);

    await test("only active Normal/Advising Students can manage calendar connections", async () => {
      assert.equal((await api("get", "", null)).status, 401);
      for (const viewer of [f.viewers.admin, f.viewers.coordinator, f.viewers.advisor]) assert.equal((await api("get", "", viewer)).status, 403);
      for (const viewer of [f.viewers.student1, f.viewers.normal]) assert.equal((await api("get", "", viewer)).body.status, "DISCONNECTED");
      await models.User.updateOne({ _id: f.viewers.student1.id }, { $set: { accountStatus: "INACTIVE" } });
      assert.equal((await api("get", "")).status, 403);
      await models.User.updateOne({ _id: f.viewers.student1.id }, { $set: { accountStatus: "ACTIVE" } });
    });
    await test("missing configuration disables OAuth without leaking secrets or contacting Google", async () => {
      delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
      const before = google.calls.length;
      assert.equal((await api("get", "")).body.configured, false);
      assert.equal((await api("post", "/google/authorize", undefined, {})).status, 503);
      assert.equal(google.calls.length, before);
      process.env.GOOGLE_CALENDAR_CLIENT_SECRET = environment.GOOGLE_CALENDAR_CLIENT_SECRET;
    });
    await test("Joi blocks client user IDs, passwords, event payloads and malformed callbacks", async () => {
      for (const path of ["/google/authorize", "/synchronize"]) {
        assert.equal((await api("post", path, undefined, { userId: f.viewers.student2.id })).status, 400);
        assert.equal((await api("post", path, undefined, { password: "never-store-this" })).status, 400);
      }
      assert.equal((await api("get", "?studentId=61-00002")).status, 400);
      assert.equal((await request(app).get("/api/calendar/google/callback?state=bad&code=code")).status, 400);
    });
    await test("OAuth requests app-created-calendar scope, offline access, PKCE and browser-bound one-time state", async () => {
      const attempt = await begin();
      assert.equal(attempt.url.origin, "https://accounts.google.com");
      assert.equal(attempt.url.searchParams.get("scope"), "https://www.googleapis.com/auth/calendar.app.created");
      assert.equal(attempt.url.searchParams.get("access_type"), "offline");
      assert.equal(attempt.url.searchParams.get("code_challenge_method"), "S256");
      assert.match(attempt.response.headers["set-cookie"][0], /HttpOnly/);
      assert.match(attempt.response.headers["set-cookie"][0], /SameSite=Lax/);
      assert.equal((await request(app).get("/api/calendar/google/callback").query({ code: "code", state: attempt.url.searchParams.get("state") })).status, 400);
      assert.equal((await complete(attempt)).status, 303);
      const exchange = google.calls.findLast((call) => call.url.endsWith("/token"));
      assert.equal(crypto.createHash("sha256").update(exchange.body.code_verifier).digest("base64url"), attempt.url.searchParams.get("code_challenge"));
      assert.equal((await complete(attempt)).status, 400);
    });
    await test("expired and denied OAuth responses never establish a new connection", async () => {
      const expired = await begin(f.viewers.student2);
      await CalendarOAuthState.updateOne({ user: f.viewers.student2.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      assert.equal((await complete(expired)).status, 400);
      const denied = await begin(f.viewers.student2);
      const response = await request(app).get("/api/calendar/google/callback").set("Cookie", denied.cookie)
        .query({ error: "access_denied", state: denied.url.searchParams.get("state") });
      assert.equal(response.status, 303); assert.match(response.headers.location, /calendar=denied$/);
      assert.equal((await api("get", "", f.viewers.student2)).body.status, "DISCONNECTED");
    });
    await test("missing offline token or scope is rejected, even after OAuth consent", async () => {
      for (const field of ["missingRefresh", "missingScope"]) {
        const attempt = await begin(f.viewers.student2);
        google.state[field] = true;
        assert.equal((await complete(attempt)).status, 409);
        google.state[field] = false;
      }
    });
    await test("tokens are encrypted, user-bound, hidden from queries and never returned in API JSON", async () => {
      const connection = await currentConnection();
      assert.notEqual(connection.accessToken, "test-access-token");
      assert.equal(decrypt(connection.accessToken, f.viewers.student1.id), "test-access-token");
      assert.throws(() => decrypt(connection.accessToken, f.viewers.student2.id));
      const plain = await CalendarConnection.findById(connection._id).lean();
      assert.equal(plain.accessToken, undefined); assert.equal(plain.refreshToken, undefined);
      assert.equal(connection.toJSON().accessToken, undefined);
      const body = (await api("get", "")).body;
      assert.equal(body.status, "CONNECTED"); assert.ok(!JSON.stringify(body).includes("token"));
      connection.accessToken = "plaintext-token";
      await assert.rejects(() => connection.validate(), /accessToken/);
    });
    await test("unprocessed, reopened and cross-user schedule requests cannot export data", async () => {
      const before = google.calls.length;
      await models.Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status: "REOPENED" } });
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 409);
      await models.Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status: "PROCESSED" } });
      assert.equal((await api("post", "/synchronize", undefined, { scheduleId: String(f.schedules.sch2._id) })).status, 400);
      assert.equal(google.calls.length, before);
    });
    await test("processed advising schedule creates a dedicated Cairo calendar and recurring course events", async () => {
      const result = await api("post", "/synchronize", undefined, {});
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const calendar = await currentCalendar();
      assert.equal(calendar.timeZone, "Africa/Cairo");
      assert.equal(calendar.events.size, result.body.eventCount);
      assert.ok(result.body.eventCount >= 5);
      for (const event of calendar.events.values()) {
        assert.equal(event.start.timeZone, "Africa/Cairo"); assert.equal(event.end.timeZone, "Africa/Cairo");
        assert.match(event.summary, /CSEN/); assert.match(event.description, /Slot:.*\nTime:.*\nRoom:/);
        assert.match(event.recurrence[0], /^RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=\d+$/);
        assert.ok(!event.attendees, "No invitations or student identities are sent");
      }
      assert.ok((await currentConnection()).lastSynchronizedAt);
    });
    await test("repeated sync updates existing events rather than duplicating them", async () => {
      const before = (await currentCalendar()).events.size;
      const result = await api("post", "/synchronize", undefined, {});
      assert.equal(result.status, 200); assert.equal((await currentCalendar()).events.size, before);
    });
    await test("event descriptions contain instructors when available and changed rooms are reconciled", async () => {
      const offering = await models.CourseOffering.findById(f.offerings.offA._id);
      offering.instructors = [{ fullName: "Dr. Calendar", email: "calendar@guc.edu.eg" }];
      offering.groups[0].room = "H9";
      await offering.save();
      const result = await api("post", "/synchronize", undefined, {});
      assert.equal(result.status, 200);
      const event = [...(await currentCalendar()).events.values()].find((value) => value.summary.includes("CSEN 501"));
      assert.equal(event.location, "H9"); assert.match(event.description, /Instructor: Dr. Calendar/);
    });
    await test("recurrence is teaching-period bounded and biweekly local times stay stable across Cairo DST", () => {
      const activity = { courseId: "course", courseCode: "CSEN 100", courseName: "DST course", type: "LECTURE", groupNumber: 1,
        day: "THURSDAY", startTime: "08:15", endTime: "09:45", room: "H1", frequency: "BIWEEKLY" };
      const events = buildCalendarEvents({ scheduleId: "test", courses: [], weeklyActivities: [activity] },
        { teachingStartDate: "2026-10-20T00:00:00Z", teachingEndDate: "2026-11-10T00:00:00Z" }, [], "student");
      const event = [...events.values()][0];
      assert.equal(event.start.dateTime, "2026-10-22T08:15:00");
      assert.equal(event.start.timeZone, "Africa/Cairo");
      assert.deepEqual(event.recurrence, ["RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=2"]);
      assert.throws(() => buildCalendarEvents({ weeklyActivities: [] }, { teachingStartDate: "bad", teachingEndDate: "bad" }, [], "student"));
      assert.throws(() => buildCalendarEvents({ weeklyActivities: [] }, { teachingStartDate: null, teachingEndDate: new Date() }, [], "student"));
    });
    await test("stale app events are deleted after upserts while unrelated calendar events are kept", async () => {
      const calendar = await currentCalendar();
      calendar.events.set("unrelated", { id: "unrelated", summary: "Personal event" });
      const before = calendar.events.size;
      await models.Schedule.updateOne({ _id: f.schedules.sch1._id }, { $pull: { entries: { course: f.courses.cB._id } }, $inc: { version: 1 } });
      google.state.pageSize = 2;
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 200);
      assert.equal(calendar.events.size, before - 1); assert.ok(calendar.events.has("unrelated"));
      google.state.pageSize = 2500;
    });
    await test("expired access tokens refresh securely and revoked grants require reconnection", async () => {
      await CalendarConnection.updateOne({ user: f.viewers.student1.id }, { $set: { tokenExpiresAt: new Date(0) } });
      const before = google.calls.length;
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 200);
      assert.ok(google.calls.slice(before).some((call) => call.body.grant_type === "refresh_token"));
      await CalendarConnection.updateOne({ user: f.viewers.student1.id }, { $set: { tokenExpiresAt: new Date(0) } });
      google.state.invalidGrant = true;
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 409);
      google.state.invalidGrant = false;
      assert.equal((await api("get", "")).body.status, "ERROR");
      await connect();
    });
    await test("provider failure preserves the last successful sync and releases the lock", async () => {
      const before = (await currentConnection()).lastSynchronizedAt.getTime();
      google.state.fail = true;
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 502);
      google.state.fail = false;
      const connection = await currentConnection();
      assert.equal(connection.lastSynchronizedAt.getTime(), before); assert.equal(connection.syncOwner, undefined);
    });
    await test("a lost provider response can be retried without duplicate events or false success", async () => {
      const stored = await models.Schedule.findById(f.schedules.sch1._id);
      stored.entries.push({ course: f.courses.cX._id, courseOffering: f.offerings.offX._id, lectureGroupNumber: 1, creditHours: 4 });
      stored.version += 1;
      await stored.save();
      const before = (await currentCalendar()).events.size;
      const lastSync = (await currentConnection()).lastSynchronizedAt.getTime();
      google.state.lostInsertResponse = true;
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 502);
      assert.equal((await currentConnection()).lastSynchronizedAt.getTime(), lastSync);
      assert.equal((await currentCalendar()).events.size, before + 1);
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 200);
      assert.equal((await currentCalendar()).events.size, before + 1);
    });
    await test("concurrent synchronization is rejected and retry remains safe", async () => {
      let paused;
      const started = new Promise((resolve) => { paused = resolve; });
      google.state.pause = async () => { paused(); await new Promise((resolve) => { releasePause = resolve; }); };
      const first = api("post", "/synchronize", undefined, {}).then((value) => value);
      await started;
      const second = await api("post", "/synchronize", undefined, {});
      assert.equal(second.status, 409);
      releasePause(); releasePause = null;
      assert.equal((await first).status, 200);
    });
    await test("schedule changes during synchronization cannot report success", async () => {
      google.state.pause = async () => { await models.Schedule.updateOne({ _id: f.schedules.sch1._id }, { $inc: { version: 1 } }); };
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 409);
      assert.equal((await currentConnection()).syncOwner, undefined);
    });
    await test("Normal Students can synchronize only their own processed standard schedule", async () => {
      const normal = await models.Student.findOne({ studentId: "61-00003" });
      const template = await StandardScheduleTemplate.create({ academicTerm: f.term._id, major: "CS", semester: 5, studyGroup: "1", groupNumber: 1,
        name: "Calendar test template", publicationStatus: "PUBLISHED", courses: f.schedules.sch1.entries, registeredCreditHours: 16 });
      await models.Schedule.create({ student: normal._id, academicTerm: f.term._id, scheduleType: "STANDARD", standardScheduleTemplate: template._id,
        status: "PROCESSED", entries: f.schedules.sch1.entries, registeredCreditHours: 16 });
      await connect(f.viewers.normal);
      const result = await api("post", "/synchronize", f.viewers.normal, {});
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const normalConnection = await CalendarConnection.findOne({ user: f.viewers.normal.id });
      assert.notEqual(normalConnection.calendarId, (await currentConnection()).calendarId);
    });
    await test("disconnect revokes consent, clears secrets and invalidates outstanding authorization", async () => {
      const pending = await begin();
      const result = await api("delete", "", undefined, {});
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const connection = await currentConnection();
      assert.equal(connection.status, "DISCONNECTED"); assert.equal(connection.accessToken, undefined); assert.equal(connection.refreshToken, undefined);
      assert.equal((await complete(pending)).status, 400);
      assert.equal((await api("post", "/synchronize", undefined, {})).status, 409);
      assert.ok(google.calls.some((call) => call.url.endsWith("/revoke")));
    });
    await test("disconnect during code exchange prevents a late callback from reconnecting the account", async () => {
      const pending = await begin(f.viewers.student2);
      let started;
      const ready = new Promise((resolve) => { started = resolve; });
      google.state.tokenPause = async () => { started(); await new Promise((resolve) => { releasePause = resolve; }); };
      const callback = complete(pending).then((value) => value);
      await ready;
      assert.equal((await api("delete", "", f.viewers.student2, {})).status, 200);
      releasePause(); releasePause = null;
      assert.equal((await callback).status, 409);
      assert.equal((await api("get", "", f.viewers.student2)).body.status, "DISCONNECTED");
    });
    await test("an account disabled after authorization starts cannot finish connecting", async () => {
      const pending = await begin(f.viewers.student2);
      await models.User.updateOne({ _id: f.viewers.student2.id }, { $set: { accountStatus: "INACTIVE" } });
      assert.equal((await complete(pending)).status, 403);
      await models.User.updateOne({ _id: f.viewers.student2.id }, { $set: { accountStatus: "ACTIVE" } });
    });
    await test("calendar credentials CORS is limited to the configured frontend origin", async () => {
      const corsApp = express();
      corsApp.use(cors(require("../../src/middleware/corsOptions")));
      corsApp.post("/api/calendar/google/authorize", (_req, res) => res.json({}));
      const result = await request(corsApp).options("/api/calendar/google/authorize").set("Origin", "http://localhost:5173").set("Access-Control-Request-Method", "POST");
      assert.equal(result.headers["access-control-allow-origin"], "http://localhost:5173");
      assert.equal(result.headers["access-control-allow-credentials"], "true");
      const hostile = await request(corsApp).options("/api/calendar/google/authorize").set("Origin", "https://hostile.test").set("Access-Control-Request-Method", "POST");
      assert.notEqual(hostile.headers["access-control-allow-origin"], "https://hostile.test");
    });
    if (process.argv.includes("--ui")) {
      await connect();
      const { pathToFileURL } = require("node:url");
      const path = require("node:path");
      const { runCalendarUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteCalendarConnection.mjs")).href);
      const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
      try { await runCalendarUi({ baseUrl: `http://127.0.0.1:${server.address().port}`, viewers: f.viewers, bearer, test, google }); }
      finally { await new Promise((resolve) => server.close(resolve)); }
    }
  } finally {
    if (releasePause) releasePause();
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(originals)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await stopDb(); finish();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
