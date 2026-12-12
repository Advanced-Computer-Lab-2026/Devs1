const crypto = require("node:crypto");
const mongoose = require("mongoose");
const CalendarConnection = require("../models/CalendarConnection");
const CalendarOAuthState = require("../models/CalendarOAuthState");
const StudentEvent = require("../models/StudentEvent");
const User = require("../models/User");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const { getProcessedScheduleForDownload } = require("./scheduleService");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const provider = require("./googleCalendarProvider");
const {
  buildCalendarEvents,
  buildGoogleStudentEvent,
  studentGoogleEventId,
  TIME_ZONE,
} = require("./calendarEvents");
const { httpError, config, configured, hash, secret, encrypt, decrypt } = require("./calendarSecurity");

const CALENDAR_SUMMARY = "GUC Schedule & Events";

const identity = async (viewer) => {
  if (viewer?.role !== "STUDENT" || !/^[a-f\d]{24}$/i.test(viewer.id || "")) throw httpError(403, "Calendar connections are available to students only.");
  const user = await User.findOne({ _id: viewer.id, role: "STUDENT", accountStatus: "ACTIVE" }).select("_id").lean();
  const student = user && await Student.findOne({ user: user._id, studentType: { $in: ["NORMAL", "ADVISING"] } }).select("_id user").lean();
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

const createAuthorizedClient = (connection, viewerId, extraCheck = null) => {
  const ownLock = { _id: connection._id, syncOwner: connection.syncOwner };
  const checkCurrent = async () => {
    const result = await CalendarConnection.updateOne({ ...ownLock, syncLockUntil: { $gt: new Date() } },
      { $set: { syncLockUntil: lockExpiry() } }, { runValidators: true });
    if (!result.matchedCount) {
      throw httpError(409, "The calendar connection changed during synchronization. Please try again.");
    }
    if (extraCheck) await extraCheck();
  };
  let accessToken;
  const refresh = async () => {
    let tokens;
    try { tokens = await provider.token({ grant_type: "refresh_token", refresh_token: decrypt(connection.refreshToken, viewerId) }); }
    catch (error) {
      if (error.invalidGrant || error.providerStatus === 401) {
        await CalendarConnection.updateOne(ownLock, { $set: { status: "ERROR" } }, { runValidators: true });
        throw httpError(409, "Your Google Calendar authorization expired or was revoked. Please reconnect.");
      }
      throw error;
    }
    validateTokens(tokens);
    accessToken = tokens.access_token;
    await CalendarConnection.updateOne(ownLock, { $set: { accessToken: encrypt(accessToken, viewerId),
      tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      ...(tokens.refresh_token ? { refreshToken: encrypt(tokens.refresh_token, viewerId) } : {}),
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
  const initToken = async () => {
    await checkCurrent();
    if (!connection.tokenExpiresAt || connection.tokenExpiresAt.getTime() <= Date.now() + 60000) await refresh();
    else accessToken = decrypt(connection.accessToken, viewerId);
  };
  const ensureCalendar = async () => {
    let calendarId = connection.calendarId;
    if (calendarId) {
      try { await api("GET", `/calendars/${encodeURIComponent(calendarId)}`); }
      catch (error) { if (![403, 404].includes(error.providerStatus)) throw error; calendarId = null; }
    }
    if (!calendarId) {
      const calendar = await api("POST", "/calendars", { summary: CALENDAR_SUMMARY, timeZone: TIME_ZONE });
      if (!calendar.id || typeof calendar.id !== "string") throw httpError(502, "Google returned an invalid calendar response.");
      calendarId = calendar.id;
      await CalendarConnection.updateOne(ownLock, { $set: { calendarId } }, { runValidators: true });
    }
    return calendarId;
  };
  return { ownLock, checkCurrent, initToken, ensureCalendar, api };
};

const upsertGoogleEvent = async ({ api, eventsPath, id, event, propertyKey, expectedValue }) => {
  try {
    return await api("POST", eventsPath, { id, ...event });
  } catch (error) {
    if (error.providerStatus !== 409) throw error;
    const current = await api("GET", `${eventsPath}/${id}`);
    if (current.extendedProperties?.private?.[propertyKey] !== expectedValue) {
      throw httpError(409, "A calendar event could not be safely updated. Please reconnect or contact administration.");
    }
    return api("PUT", `${eventsPath}/${id}`, event);
  }
};

const syncPersonalEventsUnderLock = async ({ api, viewerId, studentId, calendarId }) => {
  if (mongoose.connection.readyState !== 1) return 0;
  const events = await StudentEvent.find({ student: studentId }).populate("course", "code name");
  if (!events.length) return 0;
  const eventsPath = `/calendars/${encodeURIComponent(calendarId)}/events`;
  let count = 0;
  for (const eventDoc of events) {
    const id = studentGoogleEventId(viewerId, String(eventDoc._id));
    const payload = buildGoogleStudentEvent(eventDoc);
    try {
      const saved = eventDoc.googleEventId && eventDoc.googleCalendarId === calendarId
        ? await api("PUT", `${eventsPath}/${eventDoc.googleEventId}`, payload).catch(async (err) => {
          if (err.providerStatus === 404 || err.providerStatus === 410) {
            return upsertGoogleEvent({ api, eventsPath, id, event: payload, propertyKey: "devs1Event", expectedValue: String(eventDoc._id) });
          }
          throw err;
        })
        : await upsertGoogleEvent({ api, eventsPath, id, event: payload, propertyKey: "devs1Event", expectedValue: String(eventDoc._id) });
      eventDoc.googleCalendarId = calendarId;
      eventDoc.googleEventId = saved?.id || id;
      eventDoc.googleEventLink = saved?.htmlLink || eventDoc.googleEventLink || "";
      eventDoc.syncStatus = "SYNCED";
      eventDoc.syncError = "";
      eventDoc.lastSyncedAt = new Date();
      await eventDoc.save();
      count++;
    } catch (error) {
      eventDoc.syncStatus = "FAILED";
      eventDoc.syncError = String(error.message || "Unable to sync event.").slice(0, 300);
      await eventDoc.save();
    }
  }
  return count;
};

const syncProcessedScheduleUnderLock = async ({ viewer, student, connection }) => {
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
  const client = createAuthorizedClient(connection, viewer.id, async () => {
    if (!await Schedule.exists({ _id: stored._id, student: student._id, status: "PROCESSED", version: stored.version })) {
      throw httpError(409, "The schedule or calendar connection changed during synchronization. Please try again.");
    }
  });
  await client.initToken();
  const calendarId = await client.ensureCalendar();
  const eventsPath = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const remote = new Map();
  let pageToken;
  let pageCount = 0;
  do {
    if (++pageCount > 100) throw httpError(502, "The calendar returned too many pages. Please contact administration.");
    const params = new URLSearchParams({ privateExtendedProperty: `devs1Schedule=${schedule.scheduleId}`, singleEvents: "false", maxResults: "2500" });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await client.api("GET", `${eventsPath}?${params}`);
    if (!Array.isArray(page.items)) throw httpError(502, "Google returned an invalid events response.");
    for (const event of page.items) {
      if (event.extendedProperties?.private?.devs1Schedule === schedule.scheduleId && event.id) remote.set(event.id, event);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  for (const [id, event] of desired) {
    const existing = remote.get(id);
    if (existing) await client.api("PUT", `${eventsPath}/${id}`, event);
    else await upsertGoogleEvent({ api: client.api, eventsPath, id, event, propertyKey: "devs1Schedule", expectedValue: schedule.scheduleId });
  }
  // Only stale series belonging to this student's current schedule are removed (devs1Event personal events are never touched).
  for (const id of remote.keys()) {
    if (!desired.has(id)) {
      try { await client.api("DELETE", `${eventsPath}/${id}`); }
      catch (error) { if (![404, 410].includes(error.providerStatus)) throw error; }
    }
  }
  await syncPersonalEventsUnderLock({ api: client.api, viewerId: viewer.id, studentId: student._id, calendarId }).catch(() => {});
  await client.checkCurrent();
  const synchronizedAt = new Date();
  await CalendarConnection.updateOne(client.ownLock, { $set: { lastSynchronizedAt: synchronizedAt } }, { runValidators: true });
  return { message: "Your processed schedule was synchronized with Google Calendar.", eventCount: desired.size, synchronizedAt, timeZone: TIME_ZONE };
};

const clearStaleScheduleEventsUnderLock = async ({ viewerId, studentId, connection }) => {
  if (!connection.calendarId) return;
  const activeTerm = await getCurrentActiveAcademicTerm();
  if (!activeTerm) return;
  const schedules = await Schedule.find({ student: studentId, academicTerm: activeTerm._id }).select("_id").lean();
  if (!schedules.length) return;
  const client = createAuthorizedClient(connection, viewerId);
  await client.initToken();
  const eventsPath = `/calendars/${encodeURIComponent(connection.calendarId)}/events`;
  for (const item of schedules) {
    const sid = String(item._id);
    const params = new URLSearchParams({ privateExtendedProperty: `devs1Schedule=${sid}`, singleEvents: "false", maxResults: "2500" });
    let page;
    try { page = await client.api("GET", `${eventsPath}?${params}`); }
    catch (error) { if ([403, 404].includes(error.providerStatus)) return; throw error; }
    for (const remoteEvent of page.items || []) {
      if (remoteEvent.extendedProperties?.private?.devs1Schedule === sid && remoteEvent.id) {
        try { await client.api("DELETE", `${eventsPath}/${remoteEvent.id}`); }
        catch (error) { if (![404, 410].includes(error.providerStatus)) throw error; }
      }
    }
  }
};

const completeCalendarAuthorization = async (query, browserNonce) => {
  config();
  if (!browserNonce || !/^[a-f0-9]{64}$/.test(browserNonce)) throw httpError(400, "Calendar authorization expired or did not originate in this browser. Please reconnect.");
  const attempt = await CalendarOAuthState.findOneAndDelete({ stateHash: hash(query.state), browserHash: hash(browserNonce), expiresAt: { $gt: new Date() } }).select("+verifier");
  if (!attempt) throw httpError(400, "Calendar authorization expired or was already used. Please reconnect.");
  const student = await identity({ id: String(attempt.user), role: "STUDENT" });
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

  // Create calendar + backfill personal events & processed schedule on connect without blocking OAuth completion if Google is unreachable.
  const viewer = { id: String(attempt.user), role: "STUDENT" };
  try {
    const locked = await acquireConnection(viewer);
    try {
      const client = createAuthorizedClient(locked, viewer.id);
      await client.initToken();
      const calendarId = await client.ensureCalendar();
      await syncPersonalEventsUnderLock({ api: client.api, viewerId: viewer.id, studentId: student._id, calendarId });
      const activeTerm = await getCurrentActiveAcademicTerm();
      const hasProcessed = activeTerm && await Schedule.exists({ student: student._id, academicTerm: activeTerm._id, status: "PROCESSED" });
      if (hasProcessed) {
        await syncProcessedScheduleUnderLock({ viewer, student, connection: locked }).catch(() => {});
      }
    } finally {
      await releaseConnection(locked);
    }
  } catch (err) {
    console.warn("Initial calendar backfill deferred after OAuth connect:", err.message);
  }
  return "connected";
};

const synchronizeCalendar = async (viewer) => {
  const student = await identity(viewer);
  config();
  const connection = await acquireConnection(viewer);
  try {
    return await syncProcessedScheduleUnderLock({ viewer, student, connection });
  } finally {
    await releaseConnection(connection);
  }
};

const pushStudentEventToGoogle = async (viewer, eventDoc) => {
  if (!configured()) return { synced: false, reason: "NOT_CONFIGURED" };
  const statusDoc = await CalendarConnection.findOne(connectionFilter(viewer.id)).select("status").lean();
  if (!statusDoc || statusDoc.status !== "CONNECTED") {
    return { synced: false, reason: "NOT_CONNECTED" };
  }
  config();
  const connection = await acquireConnection(viewer);
  try {
    const client = createAuthorizedClient(connection, viewer.id);
    await client.initToken();
    const calendarId = await client.ensureCalendar();
    const eventsPath = `/calendars/${encodeURIComponent(calendarId)}/events`;
    const id = studentGoogleEventId(viewer.id, String(eventDoc._id));
    const payload = buildGoogleStudentEvent(eventDoc);
    const saved = eventDoc.googleEventId && eventDoc.googleCalendarId === calendarId
      ? await client.api("PUT", `${eventsPath}/${eventDoc.googleEventId}`, payload).catch(async (err) => {
        if (err.providerStatus === 404 || err.providerStatus === 410) {
          return upsertGoogleEvent({ api: client.api, eventsPath, id, event: payload, propertyKey: "devs1Event", expectedValue: String(eventDoc._id) });
        }
        throw err;
      })
      : await upsertGoogleEvent({ api: client.api, eventsPath, id, event: payload, propertyKey: "devs1Event", expectedValue: String(eventDoc._id) });
    return {
      synced: true,
      calendarId,
      googleEventId: saved?.id || id,
      googleEventLink: saved?.htmlLink || "",
      syncedAt: new Date(),
    };
  } finally {
    await releaseConnection(connection);
  }
};

const deleteStudentEventFromGoogle = async (viewer, eventDoc) => {
  if (!eventDoc?.googleEventId || !configured()) return { removed: false };
  const statusDoc = await CalendarConnection.findOne(connectionFilter(viewer.id)).select("status calendarId").lean();
  if (!statusDoc || statusDoc.status !== "CONNECTED") return { removed: false };
  config();
  const connection = await acquireConnection(viewer);
  try {
    const calendarId = eventDoc.googleCalendarId || connection.calendarId;
    if (!calendarId) return { removed: false };
    const client = createAuthorizedClient(connection, viewer.id);
    await client.initToken();
    try {
      await client.api("DELETE", `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventDoc.googleEventId)}`);
    } catch (error) {
      if (![404, 410].includes(error.providerStatus)) throw error;
    }
    return { removed: true };
  } finally {
    await releaseConnection(connection);
  }
};

const autoSyncStudentSchedule = async ({ userId, studentId, retryOnLock = true } = {}) => {
  if (!configured() || mongoose.connection.readyState !== 1) return;
  try {
    let resolvedStudent = null;
    if (studentId) {
      resolvedStudent = await Student.findById(studentId).select("_id user studentType").lean();
    } else if (userId) {
      resolvedStudent = await Student.findOne({ user: userId }).select("_id user studentType").lean();
    }
    if (!resolvedStudent || !["NORMAL", "ADVISING"].includes(resolvedStudent.studentType)) return;
    const viewerId = String(userId || resolvedStudent.user);
    const connMeta = await CalendarConnection.findOne(connectionFilter(viewerId)).select("status").lean();
    if (!connMeta || connMeta.status !== "CONNECTED") return;

    const viewer = { id: viewerId, role: "STUDENT" };
    const connection = await acquireConnection(viewer);
    try {
      const activeTerm = await getCurrentActiveAcademicTerm();
      const hasProcessed = activeTerm && await Schedule.exists({
        student: resolvedStudent._id,
        academicTerm: activeTerm._id,
        status: "PROCESSED",
      });
      if (hasProcessed) {
        await syncProcessedScheduleUnderLock({ viewer, student: resolvedStudent, connection });
      } else {
        await clearStaleScheduleEventsUnderLock({ viewerId, studentId: resolvedStudent._id, connection });
      }
    } finally {
      await releaseConnection(connection);
    }
  } catch (error) {
    if (retryOnLock && error?.statusCode === 409 && /in progress/i.test(error.message || "")) {
      const timer = setTimeout(() => {
        autoSyncStudentSchedule({ userId, studentId, retryOnLock: false }).catch(() => {});
      }, 1500);
      if (typeof timer.unref === "function") timer.unref();
      return;
    }
    console.warn("Automatic Google Calendar schedule sync skipped:", error.message);
  }
};

const autoSyncStudentsSchedules = async (targets = []) => {
  if (!targets?.length || !configured() || mongoose.connection.readyState !== 1) return;
  const seen = new Set();
  const unique = [];
  for (const target of targets) {
    const key = String(target.studentId || target.userId || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(target);
  }
  await Promise.allSettled(unique.map((target) => autoSyncStudentSchedule(target)));
};

const disconnectCalendar = async (viewer) => {
  await identity(viewer);
  const existing = await CalendarConnection.exists(connectionFilter(viewer.id));
  if (!existing) {
    await CalendarOAuthState.deleteMany({ user: viewer.id });
    if (mongoose.connection.readyState === 1) {
      await StudentEvent.updateMany(
        { user: viewer.id },
        { $set: { googleCalendarId: "", googleEventId: "", googleEventLink: "", syncStatus: "NOT_SYNCED", syncError: "", lastSyncedAt: null } }
      );
    }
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
    if (mongoose.connection.readyState === 1) {
      await StudentEvent.updateMany(
        { user: viewer.id },
        { $set: { googleCalendarId: "", googleEventId: "", googleEventLink: "", syncStatus: "NOT_SYNCED", syncError: "", lastSyncedAt: null } }
      );
    }
    return { message: "Google Calendar is disconnected. The app-created schedule calendar was removed and access was revoked.", revoked };
  } finally { await releaseConnection(connection); }
};

module.exports = {
  getCalendarStatus,
  beginCalendarAuthorization,
  completeCalendarAuthorization,
  synchronizeCalendar,
  disconnectCalendar,
  pushStudentEventToGoogle,
  deleteStudentEventFromGoogle,
  autoSyncStudentSchedule,
  autoSyncStudentsSchedules,
};
