const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-for-events";
process.env.GOOGLE_CALENDAR_CLIENT_ID = "test-google-client-id";
process.env.GOOGLE_CALENDAR_CLIENT_SECRET = "test-google-client-secret";
process.env.GOOGLE_CALENDAR_REDIRECT_URI = "http://localhost:5000/api/calendar/callback";
process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
process.env.CLIENT_ORIGIN = "http://localhost:5173";

const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";

// Stub Google Calendar provider BEFORE loading routes/services
const googleState = {
  calendars: new Map(),
  events: new Map(), // calendarId -> Map(eventId -> eventBody)
  failNextWrite: false,
  calls: [],
};

const googleProviderId = require.resolve("./src/services/googleCalendarProvider");
require.cache[googleProviderId] = {
  id: googleProviderId,
  filename: googleProviderId,
  loaded: true,
  exports: {
    SCOPE: GOOGLE_SCOPE,
    token: async () => ({
      access_token: "test-access-token",
      refresh_token: "test-refresh-token",
      token_type: "Bearer",
      scope: GOOGLE_SCOPE,
      expires_in: 3600,
    }),
    revoke: async () => true,
    api: async (_token, method, path, body) => {
      googleState.calls.push({ method, path, body });
      if (method === "POST" && path === "/calendars") {
        const id = `gcal-${googleState.calendars.size + 1}@group.calendar.google.com`;
        googleState.calendars.set(id, { id, ...body });
        googleState.events.set(id, new Map());
        return { id, summary: body.summary };
      }
      if (method === "GET" && /^\/calendars\/[^/]+$/.test(path)) {
        const id = decodeURIComponent(path.slice("/calendars/".length));
        if (!googleState.calendars.has(id)) {
          throw Object.assign(new Error("Not Found"), { providerStatus: 404 });
        }
        return googleState.calendars.get(id);
      }
      if (method === "DELETE" && /^\/calendars\/[^/]+$/.test(path)) {
        const id = decodeURIComponent(path.slice("/calendars/".length));
        googleState.calendars.delete(id);
        googleState.events.delete(id);
        return {};
      }
      if (method === "GET" && path.includes("/events?")) {
        const calId = decodeURIComponent(path.split("/")[2]);
        const query = new URLSearchParams(path.split("?")[1] || "");
        const propFilter = query.get("privateExtendedProperty") || "";
        const [propKey, propVal] = propFilter.split("=");
        const calEvents = googleState.events.get(calId) || new Map();
        const items = [...calEvents.values()].filter((item) => {
          if (!propKey) return true;
          return item?.extendedProperties?.private?.[propKey] === propVal;
        });
        return { items };
      }
      const eventMatch = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path);
      if (eventMatch) {
        const calId = decodeURIComponent(eventMatch[1]);
        const eventId = eventMatch[2] ? decodeURIComponent(eventMatch[2]) : body?.id;
        if (!googleState.events.has(calId)) googleState.events.set(calId, new Map());
        const calEvents = googleState.events.get(calId);

        if (method === "DELETE") {
          if (!calEvents.has(eventId)) {
            throw Object.assign(new Error("Not Found"), { providerStatus: 404 });
          }
          calEvents.delete(eventId);
          return {};
        }

        if (googleState.failNextWrite) {
          googleState.failNextWrite = false;
          throw Object.assign(new Error("Simulated Google outage"), { providerStatus: 503 });
        }

        if (method === "PUT") {
          if (!calEvents.has(eventId)) {
            throw Object.assign(new Error("Not Found"), { providerStatus: 404 });
          }
          const updated = {
            ...body,
            id: eventId,
            htmlLink: `https://calendar.google.com/calendar/event?eid=${eventId}`,
          };
          calEvents.set(eventId, updated);
          return updated;
        }

        if (method === "POST") {
          const created = {
            ...body,
            id: eventId,
            htmlLink: `https://calendar.google.com/calendar/event?eid=${eventId}`,
          };
          calEvents.set(eventId, created);
          return created;
        }
      }
      throw Object.assign(new Error(`Unhandled mock Google request: ${method} ${path}`), {
        providerStatus: 500,
      });
    },
  },
};

const express = require("express");
const mountApiRoutes = require("./src/routes");
const app = express();
app.use(express.json());
mountApiRoutes(app);

const User = require("./src/models/User");
const Student = require("./src/models/Student");
const Course = require("./src/models/Course");
const CourseOffering = require("./src/models/CourseOffering");
const AcademicTerm = require("./src/models/AcademicTerm");
const Schedule = require("./src/models/Schedule");
const StudentEvent = require("./src/models/StudentEvent");
const SchedulingPreference = require("./src/models/SchedulingPreference");
const CalendarConnection = require("./src/models/CalendarConnection");
const { buildGoogleStudentEvent } = require("./src/services/calendarEvents");
const {
  beginCalendarAuthorization,
  completeCalendarAuthorization,
  autoSyncStudentSchedule,
} = require("./src/services/calendarService");
const { PREDEFINED_TIME_SLOTS, isValidPreferenceValue } = require("./src/utils/schedulingPreferenceValue");

const signToken = (user) =>
  `Bearer ${jwt.sign(
    { id: String(user._id), role: user.role, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  )}`;

async function main() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  try {
    // Seed isolated test data in dependency order (all required fields satisfied)
    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "WINTER",
      termStartDate: new Date("2026-09-20T00:00:00Z"),
      termEndDate: new Date("2027-01-31T23:59:59Z"),
      teachingStartDate: new Date("2026-10-03T00:00:00Z"),
      teachingEndDate: new Date("2027-01-14T00:00:00Z"),
      registrationStartDate: new Date("2026-09-21T00:00:00Z"),
      registrationEndDate: new Date("2026-10-15T23:59:59Z"),
      advisingStartDate: new Date("2026-09-22T00:00:00Z"),
      advisingDeadline: new Date("2027-01-20T23:59:59Z"),
      wholeScheduleSwapDeadline: new Date("2026-10-20T23:59:59Z"),
    });

    const course = await Course.create({
      code: "CSEN 401",
      name: "Computer Programming Lab",
      creditHours: 4,
      lectureHours: 2,
      tutorialHours: 1,
      labHours: 1,
      majors: ["CS"],
      recommendedSemester: 4,
      courseType: "CORE",
      offeringSeasons: ["WINTER"],
    });

    const offering = await CourseOffering.create({
      course: course._id,
      academicTerm: term._id,
      publicationStatus: "PUBLISHED",
      instructors: [
        { fullName: "Dr. Samira Hassan", email: "samira.hassan@guc.edu.eg", role: "DOCTOR" },
      ],
      groups: [
        {
          type: "LECTURE",
          frequency: "WEEKLY",
          major: "CS",
          groupNumber: 1,
          day: "SUNDAY",
          startTime: "08:15",
          endTime: "09:45",
          room: "H14",
          maximumCapacity: 80,
          assignedStudentCount: 1,
        },
        {
          type: "TUTORIAL",
          frequency: "WEEKLY",
          major: "CS",
          groupNumber: 1,
          lectureGroupNumber: 1,
          day: "TUESDAY",
          startTime: "10:00",
          endTime: "11:30",
          room: "c7.204",
          maximumCapacity: 30,
          assignedStudentCount: 1,
        },
        {
          type: "LAB",
          frequency: "WEEKLY",
          major: "CS",
          groupNumber: 1,
          day: "WEDNESDAY",
          startTime: "11:45",
          endTime: "13:15",
          room: "c7.102",
          maximumCapacity: 25,
          assignedStudentCount: 1,
        },
      ],
    });

    const [studentUser1, studentUser2, advisorUser] = await User.create([
      {
        username: "adv.student1",
        fullName: "Advising Student One",
        email: "adv1@student.guc.edu.eg",
        passwordHash: "hash",
        role: "STUDENT",
        accountStatus: "ACTIVE",
      },
      {
        username: "norm.student2",
        fullName: "Normal Student Two",
        email: "norm2@student.guc.edu.eg",
        passwordHash: "hash",
        role: "STUDENT",
        accountStatus: "ACTIVE",
      },
      {
        username: "advisor.one",
        fullName: "Advisor User",
        email: "adv@guc.edu.eg",
        passwordHash: "hash",
        role: "ADVISOR",
        accountStatus: "ACTIVE",
      },
    ]);

    const [student1, student2] = await Student.create([
      {
        user: studentUser1._id,
        studentId: "64-10001",
        major: "CS",
        currentSemester: 4,
        studentType: "ADVISING",
        gpa: 2.8,
        academicStanding: "PROBATION",
        advisingReasons: ["PROBATION"],
      },
      {
        user: studentUser2._id,
        studentId: "64-10002",
        major: "CS",
        currentSemester: 4,
        studentType: "NORMAL",
        gpa: 1.4,
        academicStanding: "GOOD_ACADEMIC_STANDING",
      },
    ]);

    const token1 = signToken(studentUser1);
    const token2 = signToken(studentUser2);
    const advisorToken = signToken(advisorUser);

    // =========================================================================
    // PART 1: Scheduling Preferences — Predefined Slots Only (Joi + Mongoose)
    // =========================================================================
    assert.equal(PREDEFINED_TIME_SLOTS.length, 5);
    assert.deepEqual(
      PREDEFINED_TIME_SLOTS.map((s) => [s.start, s.end]),
      [
        ["08:15", "09:45"],
        ["10:00", "11:30"],
        ["11:45", "13:15"],
        ["13:45", "15:15"],
        ["15:45", "17:15"],
      ]
    );

    // Accept all 5 predefined slots (both PREFERRED_TIME_RANGE and AVOIDED_TIME_RANGE)
    const prefResOk = await request(app)
      .post("/api/advising-students/me/scheduling-preferences")
      .set("Authorization", token1)
      .send({
        note: "Prefer first or third slot, avoid fifth.",
        preferences: [
          { type: "PREFERRED_TIME_RANGE", value: { start: "08:15", end: "09:45" }, priority: 1 },
          { type: "PREFERRED_TIME_RANGE", value: { start: "10:00", end: "11:30" }, priority: 2 },
          { type: "PREFERRED_TIME_RANGE", value: { start: "11:45", end: "13:15" }, priority: 3 },
          { type: "AVOIDED_TIME_RANGE", value: { start: "13:45", end: "15:15" }, priority: 4 },
          { type: "AVOIDED_TIME_RANGE", value: { start: "15:45", end: "17:15", day: "THURSDAY" }, priority: 5 },
        ],
      });
    assert.equal(prefResOk.status, 200, JSON.stringify(prefResOk.body));
    assert.equal(prefResOk.body.preferences.length, 5);
    assert.deepEqual(prefResOk.body.preferences[0].value, { start: "08:15", end: "09:45" });
    assert.deepEqual(prefResOk.body.preferences[4].value, { start: "15:45", end: "17:15", day: "THURSDAY" });
    console.log("PASS scheduling preferences accept all 5 predefined slots");

    // Reject custom non-predefined time ranges via Joi
    for (const invalidVal of [
      { start: "08:30", end: "10:00" },
      { start: "08:15", end: "11:30" },
      { start: "09:00", end: "10:30" },
      { start: "15:45", end: "17:00" },
      { start: "10:00", end: "08:15" },
    ]) {
      const badRes = await request(app)
        .post("/api/advising-students/me/scheduling-preferences")
        .set("Authorization", token1)
        .send({
          preferences: [{ type: "PREFERRED_TIME_RANGE", value: invalidVal, priority: 1 }],
          note: "",
        });
      assert.equal(badRes.status, 400, `Expected 400 for ${JSON.stringify(invalidVal)}`);
      const detailText = (badRes.body.errors || []).map((e) => e.message).join(" ");
      assert.match(detailText, /predefined slots/i, JSON.stringify(badRes.body));
    }
    // Reject directly at Mongoose schema layer too
    assert.equal(isValidPreferenceValue("PREFERRED_TIME_RANGE", { start: "08:30", end: "13:30" }), false);
    const badModel = new SchedulingPreference({
      student: student1._id,
      academicTerm: term._id,
      preferences: [{ type: "AVOIDED_TIME_RANGE", value: { start: "09:00", end: "11:00" }, priority: 1 }],
    });
    await assert.rejects(() => badModel.validate(), /Preference value must match its type/);
    console.log("PASS scheduling preferences reject arbitrary time ranges in both Joi and Mongoose");

    // =========================================================================
    // PART 2: Student Events CRUD, Validation, RBAC & Google Payload Format
    // =========================================================================

    // Non-student receives 403
    const staffEventsRes = await request(app)
      .get("/api/events")
      .set("Authorization", advisorToken);
    assert.equal(staffEventsRes.status, 403);

    // Negative Joi validation checks
    const negativePayloads = [
      { title: "", startDate: "2026-12-10", startTime: "09:00" }, // empty title
      { title: "Quiz", category: "INVALID", startDate: "2026-12-10", startTime: "09:00" },
      { title: "Quiz", startDate: "2026-02-30", startTime: "09:00" }, // invalid calendar date
      { title: "Quiz", isAllDay: false, startDate: "2026-12-10" }, // missing startTime for timed
      { title: "Quiz", isAllDay: true, startDate: "2026-12-10", startTime: "09:00" }, // time on all-day
      { title: "Quiz", isAllDay: false, startDate: "2026-12-10", startTime: "10:00", endTime: "09:30" }, // end <= start
      { title: "Quiz", isAllDay: false, startDate: "2026-12-10", startTime: "10:00", endDate: "2026-12-11" }, // endDate without endTime
      { title: "Quiz", startDate: "2026-12-10", startTime: "10:00", courseId: "not-an-id" },
    ];
    for (const payload of negativePayloads) {
      const bad = await request(app)
        .post("/api/events")
        .set("Authorization", token1)
        .send(payload);
      assert.equal(bad.status, 400, `Expected 400 for ${JSON.stringify(payload)}, got ${bad.status}`);
    }
    console.log("PASS student event Joi validation rejects invalid payloads");

    // Create event BEFORE connecting Google Calendar (local-only, optional end time omitted)
    const createLocalRes = await request(app)
      .post("/api/events")
      .set("Authorization", token1)
      .send({
        title: "Milestone 1 Submission",
        category: "DEADLINE",
        courseId: String(course._id),
        isAllDay: false,
        startDate: "2026-12-15",
        startTime: "23:45",
        description: "Submit zip via CMS",
        location: "CMS Portal",
        reminderMinutes: 30,
      });
    assert.equal(createLocalRes.status, 201, JSON.stringify(createLocalRes.body));
    assert.equal(createLocalRes.body.event.syncStatus, "NOT_SYNCED");
    assert.equal(createLocalRes.body.event.endAt, null);
    assert.equal(createLocalRes.body.event.course.code, "CSEN 401");
    const deadlineEventId = createLocalRes.body.event.id;

    // Verify Google Calendar event payload formatting for optional end time (+15m for DEADLINE, exclusive next-day for all-day)
    const deadlineDoc = await StudentEvent.findById(deadlineEventId).populate("course", "code name").lean();
    const gDeadline = buildGoogleStudentEvent(deadlineDoc);
    assert.equal(gDeadline.summary, "[Deadline] Milestone 1 Submission");
    assert.equal(gDeadline.start.dateTime, "2026-12-15T23:45:00");
    assert.equal(gDeadline.start.timeZone, "Africa/Cairo");
    assert.equal(gDeadline.end.dateTime, "2026-12-16T00:00:00");
    assert.equal(gDeadline.extendedProperties.private.devs1Event, String(deadlineEventId));
    assert.equal(gDeadline.extendedProperties.private.devs1Schedule, undefined);
    assert.deepEqual(gDeadline.reminders, { useDefault: false, overrides: [{ method: "popup", minutes: 30 }] });

    const gAllDay = buildGoogleStudentEvent({
      _id: new mongoose.Types.ObjectId(),
      title: "Project Defense Day",
      category: "EXAM",
      isAllDay: true,
      startDate: "2026-12-20",
      endDate: "2026-12-21",
    });
    assert.equal(gAllDay.start.date, "2026-12-20");
    assert.equal(gAllDay.end.date, "2026-12-22"); // exclusive end date per Google Calendar API v3
    console.log("PASS Google Calendar event payload mapping (optional end, Cairo TZ, exclusive all-day, disjoint tags)");

    // =========================================================================
    // PART 3: Connect Google Calendar ANYTIME (no processed schedule!) + Auto-Sync
    // =========================================================================
    const authRes = await beginCalendarAuthorization({ id: String(studentUser1._id), role: "STUDENT" });
    const authUrl = new URL(authRes.authorizationUrl);
    const state = authUrl.searchParams.get("state");
    const completed = await completeCalendarAuthorization(
      { code: "oauth-code", state },
      authRes.browserNonce
    );
    assert.equal(completed, "connected");

    const conn1 = await CalendarConnection.findOne({ user: studentUser1._id }).lean();
    assert.equal(conn1.status, "CONNECTED");
    assert.ok(conn1.calendarId, "App calendar should be created immediately upon connect");
    assert.equal(googleState.calendars.get(conn1.calendarId).summary, "GUC Schedule & Events");

    // Existing personal event must have been auto-backfilled to Google Calendar on connect!
    const backfilled = await StudentEvent.findById(deadlineEventId).lean();
    assert.equal(backfilled.syncStatus, "SYNCED");
    assert.ok(backfilled.googleEventId);
    assert.ok(backfilled.googleEventLink.includes("calendar.google.com"));
    assert.equal(googleState.events.get(conn1.calendarId).size, 1);
    console.log("PASS Google Calendar connects without processed schedule and backfills personal events");

    // Creating a new event while connected auto-pushes directly to Google Calendar
    const createSyncedRes = await request(app)
      .post("/api/events")
      .set("Authorization", token1)
      .send({
        title: "CSEN 401 Quiz 2",
        category: "QUIZ",
        isAllDay: false,
        startDate: "2026-12-18",
        startTime: "10:00",
        endTime: "11:00",
        location: "C7.204",
      });
    assert.equal(createSyncedRes.status, 201);
    assert.equal(createSyncedRes.body.event.syncStatus, "SYNCED");
    assert.equal(createSyncedRes.body.googleSync.synced, true);
    const quizEventId = createSyncedRes.body.event.id;
    assert.equal(googleState.events.get(conn1.calendarId).size, 2);

    // Updating the event auto-updates Google Calendar
    const updateRes = await request(app)
      .patch(`/api/events/${quizEventId}`)
      .set("Authorization", token1)
      .send({
        title: "CSEN 401 Quiz 2 (Room Changed)",
        category: "QUIZ",
        isAllDay: false,
        startDate: "2026-12-18",
        startTime: "10:30",
        endTime: "11:30",
        location: "C6.301",
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.event.syncStatus, "SYNCED");
    const quizDoc = await StudentEvent.findById(quizEventId).lean();
    const gQuiz = googleState.events.get(conn1.calendarId).get(quizDoc.googleEventId);
    assert.equal(gQuiz.summary, "[Quiz] CSEN 401 Quiz 2 (Room Changed)");
    assert.equal(gQuiz.location, "C6.301");
    assert.equal(gQuiz.start.dateTime, "2026-12-18T10:30:00");

    // Cross-student authorization isolation: Student 2 cannot edit/delete/sync Student 1's event
    const crossEdit = await request(app)
      .patch(`/api/events/${quizEventId}`)
      .set("Authorization", token2)
      .send({ title: "Hijack", category: "QUIZ", startDate: "2026-12-18", startTime: "10:00" });
    assert.equal(crossEdit.status, 404);
    const crossDelete = await request(app)
      .delete(`/api/events/${quizEventId}`)
      .set("Authorization", token2);
    assert.equal(crossDelete.status, 404);

    // Transient Google error during create still saves locally with FAILED + retry sync succeeds
    googleState.failNextWrite = true;
    const failedSyncCreate = await request(app)
      .post("/api/events")
      .set("Authorization", token1)
      .send({
        title: "Study Session",
        category: "GENERAL",
        startDate: "2026-12-19",
        startTime: "14:00",
      });
    assert.equal(failedSyncCreate.status, 201);
    assert.equal(failedSyncCreate.body.event.syncStatus, "FAILED");
    const retryRes = await request(app)
      .post(`/api/events/${failedSyncCreate.body.event.id}/sync`)
      .set("Authorization", token1)
      .send({});
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.body.event.syncStatus, "SYNCED");

    // Deleting an event removes it from both DB and Google Calendar
    const delRes = await request(app)
      .delete(`/api/events/${failedSyncCreate.body.event.id}`)
      .set("Authorization", token1);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.googleRemoved, true);
    assert.equal(googleState.events.get(conn1.calendarId).size, 2);
    console.log("PASS auto-push on create/update/delete, RBAC isolation, and transient failure retry");

    // =========================================================================
    // PART 4: Automatic Schedule Sync on PROCESSED / Update / Reopen without touching personal events
    // =========================================================================
    const sched = await Schedule.create({
      student: student1._id,
      academicTerm: term._id,
      scheduleType: "ADVISING",
      status: "PROCESSED",
      registeredCreditHours: 4,
      entries: [
        {
          course: course._id,
          courseOffering: offering._id,
          lectureGroupNumber: 1,
          tutorialGroupNumber: 1,
          labGroupNumber: 1,
          creditHours: 4,
        },
      ],
    });

    await autoSyncStudentSchedule({ studentId: student1._id });
    // Calendar now holds 2 personal events + 3 recurring schedule events (lecture, tutorial, lab) = 5!
    assert.equal(googleState.events.get(conn1.calendarId).size, 5);
    const scheduleEvents = [...googleState.events.get(conn1.calendarId).values()].filter(
      (ev) => ev?.extendedProperties?.private?.devs1Schedule === String(sched._id)
    );
    assert.equal(scheduleEvents.length, 3);

    // Reopen schedule (status -> REOPENED): auto-sync clears schedule class events ONLY, keeping both personal events!
    sched.status = "REOPENED";
    await sched.save();
    await autoSyncStudentSchedule({ studentId: student1._id });
    assert.equal(googleState.events.get(conn1.calendarId).size, 2);
    for (const remaining of googleState.events.get(conn1.calendarId).values()) {
      assert.ok(remaining.extendedProperties.private.devs1Event);
      assert.equal(remaining.extendedProperties.private.devs1Schedule, undefined);
    }
    console.log("PASS automatic schedule sync adds classes on PROCESSED and clears them on REOPENED without touching personal events");
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
