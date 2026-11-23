const crypto = require("node:crypto");
const CalendarConnection = require("../models/CalendarConnection");
const CalendarOAuthState = require("../models/CalendarOAuthState");
const User = require("../models/User");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const { getProcessedScheduleForDownload } = require("./scheduleService");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const provider = require("./googleCalendarProvider");
const { buildCalendarEvents, TIME_ZONE } = require("./calendarEvents");
const { httpError, config, configured, hash, secret, encrypt, decrypt } = require("./calendarSecurity");

const identity = async (viewer) => {
  if (viewer?.role !== "STUDENT" || !/^[a-f\d]{24}$/i.test(viewer.id || "")) throw httpError(403, "Calendar connections are available to students only.");
  const user = await User.findOne({ _id: viewer.id, role: "STUDENT", accountStatus: "ACTIVE" }).select("_id").lean();
  const student = user && await Student.findOne({ user: user._id, studentType: { $in: ["NORMAL", "ADVISING"] } }).select("_id").lean();
  if (!student) throw httpError(403, "An active student account is required.");
  return student;
};
const connectionFilter = (user) => ({ user, provider: "GOOGLE" });
const unlocked = () => ({ $or: [{ syncLockUntil: { $exists: false } }, { syncLockUntil: null }, { syncLockUntil: { $lte: new Date() } }] });
const lockExpiry = () => new Date(Date.now() + 60000);

const getCalendarStatus = async (viewer) => {
  await identity(viewer);
  const connection = await CalendarConnection.findOne(connectionFilter(viewer.id)).lean();
  return { configured: configured(), provider: "GOOGLE", timeZone: TIME_ZONE,
    status: connection?.status || "DISCONNECTED", lastSynchronizedAt: connection?.lastSynchronizedAt || null };
};

const beginCalendarAuthorization = async (viewer) => {
  await identity(viewer);
  const settings = config();
  let connection;
  try {
    connection = await CalendarConnection.findOneAndUpdate({ ...connectionFilter(viewer.id), ...unlocked() }, {
      $setOnInsert: { status: "DISCONNECTED" }, $inc: { authorizationVersion: 1 },
    }, { upsert: true, returnDocument: "after", runValidators: true });
  } catch (error) {
    if (error.code === 11000) throw httpError(409, "Calendar synchronization is in progress. Please try again shortly.");
    throw error;
  }
  const state = secret();
  const browserNonce = secret();
  const verifier = crypto.randomBytes(32).toString("base64url");
  await CalendarOAuthState.create({ user: viewer.id, stateHash: hash(state), browserHash: hash(browserNonce),
    verifier: encrypt(verifier, viewer.id), authorizationVersion: connection.authorizationVersion,
    expiresAt: new Date(Date.now() + 10 * 60000) });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: settings.clientId, redirect_uri: settings.redirectUri,
    response_type: "code", scope: provider.SCOPE, access_type: "offline", prompt: "consent", state,
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
  return { authorizationUrl: url.toString(), browserNonce };
};

const validateTokens = (tokens, requireRefresh = false) => {
  if (typeof tokens.access_token !== "string" || !tokens.access_token ||
      !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0 || tokens.expires_in > 86400 ||
      (tokens.token_type && tokens.token_type.toLowerCase() !== "bearer") ||
      (requireRefresh && (typeof tokens.refresh_token !== "string" || !tokens.refresh_token)) ||
      ((requireRefresh || tokens.scope) && !String(tokens.scope || "").split(" ").includes(provider.SCOPE))) {
    throw httpError(409, "Google did not grant the required offline calendar access. Please reconnect and allow access.");
  }
};
const completeCalendarAuthorization = async (query, browserNonce) => {
  config();
  if (!browserNonce || !/^[a-f0-9]{64}$/.test(browserNonce)) throw httpError(400, "Calendar authorization expired or did not originate in this browser. Please reconnect.");
  const attempt = await CalendarOAuthState.findOneAndDelete({ stateHash: hash(query.state), browserHash: hash(browserNonce), expiresAt: { $gt: new Date() } }).select("+verifier");
  if (!attempt) throw httpError(400, "Calendar authorization expired or was already used. Please reconnect.");
  await identity({ id: String(attempt.user), role: "STUDENT" });
  if (query.error) return "denied";
  const tokens = await provider.token({ code: query.code, redirect_uri: config().redirectUri,
    code_verifier: decrypt(attempt.verifier, attempt.user), grant_type: "authorization_code" });
  validateTokens(tokens, true);
  const connection = await CalendarConnection.findOneAndUpdate({ ...connectionFilter(attempt.user),
    authorizationVersion: attempt.authorizationVersion, ...unlocked() }, { $set: {
    accessToken: encrypt(tokens.access_token, attempt.user), refreshToken: encrypt(tokens.refresh_token, attempt.user),
    tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000), scopes: tokens.scope.split(" "),
    status: "CONNECTED", connectedAt: new Date(),
  } }, { returnDocument: "after", runValidators: true });
  if (!connection) throw httpError(409, "Calendar authorization changed or synchronization is in progress. Please reconnect.");
  return "connected";
};

const acquireConnection = async (viewer, connectedOnly = true) => {
  const owner = secret();
  const connection = await CalendarConnection.findOneAndUpdate({ ...connectionFilter(viewer.id), ...unlocked(),
    ...(connectedOnly ? { status: "CONNECTED" } : {}) }, { $set: { syncOwner: owner, syncLockUntil: lockExpiry() } },
  { returnDocument: "after", runValidators: true }).select("+accessToken +refreshToken +syncOwner +syncLockUntil");
  if (!connection) throw httpError(409, "Connect Google Calendar first, or wait for the current calendar operation to finish.");
  return connection;
};
const releaseConnection = (connection) => CalendarConnection.updateOne({ _id: connection._id, syncOwner: connection.syncOwner },
  { $unset: { syncOwner: 1, syncLockUntil: 1 } }, { runValidators: true });

const synchronizeCalendar = async (viewer) => {
  const student = await identity(viewer);
  config();
  // Resolve and validate all data before making any external calendar changes.
  const activeTerm = await getCurrentActiveAcademicTerm();
  const stored = activeTerm && await Schedule.findOne({ student: student._id, academicTerm: activeTerm._id, status: "PROCESSED" }).lean();
  if (!stored) throw httpError(409, "Only your processed schedule for the current academic term can be synchronized.");
  const schedule = await getProcessedScheduleForDownload(viewer);
  const [term, offerings] = await Promise.all([
    AcademicTerm.findById(schedule.academicTermId).lean(),
    CourseOffering.find({ _id: { $in: schedule.courses.map((course) => course.courseOfferingId).filter(Boolean) } })
      .populate("course", "lectureHours tutorialHours labHours").lean(),
  ]);
  if (!term || schedule.scheduleId !== String(stored._id) || schedule.academicTermId !== String(stored.academicTerm)) {
    throw httpError(409, "The processed schedule changed. Refresh and try again.");
  }
  for (const entry of stored.entries) {
    const offering = offerings.find((item) => String(item._id) === String(entry.courseOffering));
    if (!offering?.course) throw httpError(409, "A scheduled course offering is unavailable.");
    for (const [type, field, hours] of [["LECTURE", "lectureGroupNumber", "lectureHours"], ["TUTORIAL", "tutorialGroupNumber", "tutorialHours"], ["LAB", "labGroupNumber", "labHours"]]) {
      const selected = schedule.weeklyActivities.filter((activity) => activity.courseId === String(entry.course) && activity.type === type);
      if ((offering.course[hours] > 0 && entry[field] == null) ||
          (entry[field] != null && selected.length < Math.max(1, Math.ceil(Number(offering.course[hours] || 0) / 2)))) {
        throw httpError(409, "A processed course has incomplete meeting assignments. Please contact advising.");
      }
    }
  }
  const desired = buildCalendarEvents(schedule, term, offerings, viewer.id);
  const connection = await acquireConnection(viewer);
  const ownLock = { _id: connection._id, syncOwner: connection.syncOwner };
  const checkCurrent = async () => {
    const result = await CalendarConnection.updateOne({ ...ownLock, syncLockUntil: { $gt: new Date() } },
      { $set: { syncLockUntil: lockExpiry() } }, { runValidators: true });
    if (!result.matchedCount || !await Schedule.exists({ _id: stored._id, student: student._id, status: "PROCESSED", version: stored.version })) {
      throw httpError(409, "The schedule or calendar connection changed during synchronization. Please try again.");
    }
  };
  let accessToken;
  const refresh = async () => {
    let tokens;
    try { tokens = await provider.token({ grant_type: "refresh_token", refresh_token: decrypt(connection.refreshToken, viewer.id) }); }
    catch (error) {
      if (error.invalidGrant || error.providerStatus === 401) {
        await CalendarConnection.updateOne(ownLock, { $set: { status: "ERROR" } }, { runValidators: true });
        throw httpError(409, "Your Google Calendar authorization expired or was revoked. Please reconnect.");
      }
      throw error;
    }
    validateTokens(tokens);
    accessToken = tokens.access_token;
    await CalendarConnection.updateOne(ownLock, { $set: { accessToken: encrypt(accessToken, viewer.id),
      tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      ...(tokens.refresh_token ? { refreshToken: encrypt(tokens.refresh_token, viewer.id) } : {}),
    } }, { runValidators: true });
  };
  const api = async (method, path, body) => {
    await checkCurrent();
    try { return await provider.api(accessToken, method, path, body); }
    catch (error) {
      if (error.providerStatus !== 401) throw error;
      await refresh();
      await checkCurrent();
      return provider.api(accessToken, method, path, body);
    }
  };
  try {
    await checkCurrent();
    if (!connection.tokenExpiresAt || connection.tokenExpiresAt.getTime() <= Date.now() + 60000) await refresh();
    else accessToken = decrypt(connection.accessToken, viewer.id);
    let calendarId = connection.calendarId;
    if (calendarId) {
      try { await api("GET", `/calendars/${encodeURIComponent(calendarId)}`); }
      catch (error) { if (![403, 404].includes(error.providerStatus)) throw error; calendarId = null; }
    }
    if (!calendarId) {
      const calendar = await api("POST", "/calendars", { summary: "GUC processed schedule", timeZone: TIME_ZONE });
      if (!calendar.id || typeof calendar.id !== "string") throw httpError(502, "Google returned an invalid calendar response.");
      calendarId = calendar.id;
      await CalendarConnection.updateOne(ownLock, { $set: { calendarId } }, { runValidators: true });
    }
    const eventsPath = `/calendars/${encodeURIComponent(calendarId)}/events`;
    const remote = new Map();
    let pageToken;
    let pageCount = 0;
    do {
      if (++pageCount > 100) throw httpError(502, "The calendar returned too many pages. Please contact administration.");
      const params = new URLSearchParams({ privateExtendedProperty: `devs1Schedule=${schedule.scheduleId}`, singleEvents: "false", maxResults: "2500" });
      if (pageToken) params.set("pageToken", pageToken);
      const page = await api("GET", `${eventsPath}?${params}`);
      if (!Array.isArray(page.items)) throw httpError(502, "Google returned an invalid events response.");
      for (const event of page.items) {
        if (event.extendedProperties?.private?.devs1Schedule === schedule.scheduleId && event.id) remote.set(event.id, event);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    for (const [id, event] of desired) {
      const existing = remote.get(id);
      if (existing) await api("PUT", `${eventsPath}/${id}`, event);
      else {
        try { await api("POST", eventsPath, { id, ...event }); }
        catch (error) {
          if (error.providerStatus !== 409) throw error;
          const current = await api("GET", `${eventsPath}/${id}`);
          if (current.extendedProperties?.private?.devs1Schedule !== schedule.scheduleId) throw httpError(409, "A calendar event could not be safely updated. Please reconnect or contact administration.");
          await api("PUT", `${eventsPath}/${id}`, event);
        }
      }
    }
    // Only stale series belonging to this student's current schedule are removed.
    for (const id of remote.keys()) {
      if (!desired.has(id)) {
        try { await api("DELETE", `${eventsPath}/${id}`); }
        catch (error) { if (![404, 410].includes(error.providerStatus)) throw error; }
      }
    }
    await checkCurrent();
    const synchronizedAt = new Date();
    await CalendarConnection.updateOne(ownLock, { $set: { lastSynchronizedAt: synchronizedAt } }, { runValidators: true });
    return { message: "Your processed schedule was synchronized with Google Calendar.", eventCount: desired.size, synchronizedAt, timeZone: TIME_ZONE };
  } finally { await releaseConnection(connection); }
};

const disconnectCalendar = async (viewer) => {
  await identity(viewer);
  const existing = await CalendarConnection.exists(connectionFilter(viewer.id));
  if (!existing) {
    await CalendarOAuthState.deleteMany({ user: viewer.id });
    return { message: "Google Calendar is disconnected.", revoked: true };
  }
  const connection = await acquireConnection(viewer, false);
  try {
    // Delete only the separate calendar created by this application, before
    // revocation removes our ability to clean up its synchronized meetings.
    if (connection.calendarId) {
      if (connection.calendarId === "primary") throw httpError(409, "The calendar connection needs administrative review before disconnecting.");
      let accessToken = connection.accessToken && decrypt(connection.accessToken, viewer.id);
      const refresh = async () => {
        if (!connection.refreshToken) throw httpError(409, "Reconnect Google Calendar before disconnecting so its schedule events can be removed.");
        const tokens = await provider.token({ grant_type: "refresh_token", refresh_token: decrypt(connection.refreshToken, viewer.id) });
        validateTokens(tokens);
        accessToken = tokens.access_token;
      };
      if (!accessToken || !connection.tokenExpiresAt || connection.tokenExpiresAt.getTime() <= Date.now() + 60000) await refresh();
      const removeCalendar = () => provider.api(accessToken, "DELETE", `/calendars/${encodeURIComponent(connection.calendarId)}`);
      try { await removeCalendar(); }
      catch (error) {
        if (error.providerStatus === 401) {
          await refresh();
          try { await removeCalendar(); }
          catch (retryError) { if (![404, 410].includes(retryError.providerStatus)) throw retryError; }
        } else if (![404, 410].includes(error.providerStatus)) throw error;
      }
      // Persist cleanup before revoking, so a retry never targets a stale calendar.
      await CalendarConnection.updateOne({ _id: connection._id, syncOwner: connection.syncOwner }, {
        $unset: { calendarId: 1, lastSynchronizedAt: 1 },
      }, { runValidators: true });
    }
    let revoked = true;
    if (connection.refreshToken || connection.accessToken) {
      try { revoked = await provider.revoke(decrypt(connection.refreshToken || connection.accessToken, viewer.id)); }
      catch { revoked = false; }
    }
    if (!revoked) throw httpError(502, "Schedule events were removed, but Google access could not be revoked. Please retry disconnecting.");
    await CalendarConnection.updateOne({ _id: connection._id, syncOwner: connection.syncOwner }, {
      $set: { status: "DISCONNECTED" }, $inc: { authorizationVersion: 1 },
      $unset: { accessToken: 1, refreshToken: 1, tokenExpiresAt: 1 },
    }, { runValidators: true });
    await CalendarOAuthState.deleteMany({ user: viewer.id });
    return { message: "Google Calendar is disconnected. The app-created schedule calendar was removed and access was revoked.", revoked };
  } finally { await releaseConnection(connection); }
};

module.exports = { getCalendarStatus, beginCalendarAuthorization, completeCalendarAuthorization, synchronizeCalendar, disconnectCalendar };
