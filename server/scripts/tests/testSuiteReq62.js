#!/usr/bin/env node
// Requirement 62: offline validation plus opt-in API/MongoDB and browser checks.
// Usage: node scripts/tests/testSuiteReq62.js [--ui-offline] [--integration] [--ui]
// Integration always uses a new database; it never seeds the configured database.
const assert = require("node:assert/strict");
const {
  randomUUID
} = require("node:crypto");
const path = require("node:path");
const {
  pathToFileURL
} = require("node:url");
require("dotenv").config({
  path: path.resolve(__dirname, "../../.env"),
  quiet: true
});
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const mountApiRoutes = require("../../src/routes");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const SchedulingPreference = require("../../src/models/SchedulingPreference");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const {
  validateCreateAdvisingDraftBody,
  validateAdvisingStudentParams
} = require("../../src/validators/advisingStudentValidator");
const {
  verifyAdvisingDeadline
} = require("../../src/services/deadlineService");
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
};
const id = () => new mongoose.Types.ObjectId();
const snapshot = value => JSON.parse(JSON.stringify(value));
const scheduleStatuses = Schedule.schema.path("status").enumValues;
const timedFetch = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
const bounded = async (operation, label, milliseconds = 45000) => {
  let timeout;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`${label} exceeded ${milliseconds} ms.`)), milliseconds);
    })]);
  } finally { clearTimeout(timeout); }
};
const closeServer = async server => {
  if (!server) return;
  const closing = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  server.closeIdleConnections();
  try { await bounded(closing, "Test API shutdown", 10000); }
  finally { server.closeAllConnections(); }
};
// A deterministic hostile-input corpus, rather than random/unbounded fuzzing.
const invalidTermValues = () => [
  undefined, null, true, false, 0, 1, -1, 1.5, [], [String(id())], {},
  { $ne: null }, { $gt: "" }, { toString: String(id()) },
  "", " ", "invalid", "a".repeat(23), "a".repeat(25), "g".repeat(24), "0".repeat(12),
  " " + "a".repeat(24), "a".repeat(24) + " ", "a".repeat(24) + "\n",
  "a".repeat(24) + "\0", "Ａ".repeat(24), "a".repeat(5000),
];
const serverOwnedFields = ["_id", "student", "status", "scheduleType", "entries", "registeredCreditHours",
  "version", "lastUpdatedBy", "standardScheduleTemplate", "bachelorProject", "preferences", "createdAt",
  "updatedAt", "processedAt", "readyForStudentReviewAt", "$set", "constructor", "prototype"];
const validate = (middleware, source, value) => {
  let accepted = false;
  let status;
  let body;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    json(data) {
      body = data;
    }
  };
  middleware({
    [source]: value
  }, res, () => {
    accepted = true;
  });
  return {
    accepted,
    status,
    body
  };
};
async function offlineChecks() {
  await check("Joi accepts only the academic term and validates the GUC student ID", async () => {
    assert.equal(validate(validateCreateAdvisingDraftBody, "body", {
      academicTerm: String(id())
    }).accepted, true);
    assert.equal(validate(validateAdvisingStudentParams, "params", {
      studentId: "90-62001"
    }).accepted, true);
    assert.equal(validate(validateAdvisingStudentParams, "params", {
      studentId: "bad-id"
    }).status, 400);
  });
  await check("Joi rejects missing, null, malformed and unexpected draft inputs", async () => {
    for (const body of [undefined, null, [], {}, {
      academicTerm: null
    }, {
      academicTerm: ""
    }, {
      academicTerm: 7
    }, {
      academicTerm: {}
    }, {
      academicTerm: "invalid"
    }]) {
      assert.equal(validate(validateCreateAdvisingDraftBody, "body", body).status, 400);
    }
    for (const field of ["student", "status", "entries", "registeredCreditHours", "lastUpdatedBy", "preferences"]) {
      const result = validate(validateCreateAdvisingDraftBody, "body", {
        academicTerm: String(id()),
        [field]: "untrusted"
      });
      assert.equal(result.status, 400);
      assert.ok(result.body.errors.some(error => error.field === field));
    }
  });
  await check("Joi rejects adversarial types, operators, Unicode and every server-owned draft field", async () => {
    for (const academicTerm of invalidTermValues()) {
      assert.equal(validate(validateCreateAdvisingDraftBody, "body", { academicTerm }).status, 400,
        `Unexpectedly accepted academicTerm: ${JSON.stringify(academicTerm)}`);
    }
    for (const body of [false, true, 0, 1, "text", [], [String(id())]]) {
      assert.equal(validate(validateCreateAdvisingDraftBody, "body", body).status, 400);
    }
    for (const field of serverOwnedFields) {
      assert.equal(validate(validateCreateAdvisingDraftBody, "body", {
        academicTerm: String(id()), [field]: { nested: { $ne: null } },
      }).status, 400, field);
    }
    assert.equal(validate(validateCreateAdvisingDraftBody, "body", { academicTerm: String(id()).toUpperCase() }).accepted, true);
    for (const studentId of [null, 7, {}, [], "", "9-62001", "900-62001", "90-6200", "90-620001", "90_62001",
      " 90-62001", "90-62001 ", "90-62001\n", "٩٠-٦٢٠٠١", "90-62001/$ne", "a".repeat(1000)]) {
      assert.equal(validate(validateAdvisingStudentParams, "params", { studentId }).status, 400);
    }
  });
  await check("Mongoose validates empty drafts and rejects invalid schedule data", async () => {
    const base = {
      student: id(),
      academicTerm: id(),
      scheduleType: "ADVISING",
      status: "DRAFT",
      entries: []
    };
    await new Schedule(base).validate();
    for (const change of [{
      student: undefined
    }, {
      academicTerm: "invalid"
    }, {
      scheduleType: "OTHER"
    }, {
      status: "OTHER"
    }, {
      registeredCreditHours: -1
    }, {
      entries: [{}]
    }, {
      standardScheduleTemplate: id()
    }]) {
      await assert.rejects(new Schedule({
        ...base,
        ...change
      }).validate(), {
        name: "ValidationError"
      });
    }
  });
  await check("Mongoose rejects invalid ownership, versions and nested course entries before persistence", async () => {
    const base = { student: id(), academicTerm: id(), scheduleType: "ADVISING", status: "DRAFT", entries: [] };
    for (const change of [{ student: null }, { academicTerm: null }, { student: "invalid" },
      { status: null }, { scheduleType: null }, { version: 0 }, { version: -1 },
      { entries: [{ course: id(), courseOffering: id(), creditHours: -1 }] },
      { entries: [{ course: id(), creditHours: 2 }] }, { entries: [{ course: id(), courseOffering: id() }] },
      { entries: [{ course: "invalid", courseOffering: id(), creditHours: 2 }] }]) {
      await assert.rejects(new Schedule({ ...base, ...change }).validate(), { name: "ValidationError" });
    }
  });
}

// Requirement 62: execute the real route, authorization, Joi, controller and
// service with controlled model responses when MongoDB is unavailable.
// These checks verify application behavior, not MongoDB persistence or indexes.
async function offlineApiChecks() {
  const originals = [];
  const patch = (model, method, replacement) => {
    const original = model[method];
    originals.push(() => {
      model[method] = original;
    });
    model[method] = replacement;
  };
  const query = value => ({
    populate() {
      return this;
    },
    select() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    }
  });
  const users = [];
  const students = [];
  const advisors = [];
  const schedules = [];
  const preferences = [];
  const matches = (document, filter = {}) => Object.entries(filter).every(([key, value]) => value?.$in ? value.$in.some(candidate => String(candidate) === String(document[key])) : String(document[key]) === String(value));
  const populatedStudent = student => student ? {
    ...student,
    user: users.find(user => String(user._id) === String(student.user)) || null
  } : null;
  let server;
  const originalSecret = process.env.JWT_SECRET;
  const now = Date.now();
  const day = 86400000;
  const term = new AcademicTerm({
    academicYear: "2026/2027",
    season: "WINTER",
    termStartDate: new Date(now - 10 * day),
    termEndDate: new Date(now + 180 * day),
    teachingStartDate: new Date(now - 5 * day),
    teachingEndDate: new Date(now + 150 * day),
    registrationStartDate: new Date(now - 10 * day),
    registrationEndDate: new Date(now + 10 * day),
    advisingStartDate: new Date(now - day),
    advisingDeadline: new Date(now + 30 * day),
    wholeScheduleSwapDeadline: new Date(now + 30 * day)
  });
  let termConfigured = true;
  let activeTerm = term;
  let failSave = false;
  let failDetails = false;
  let failStaffRead = false;
  let failStudentRead = false;
  let afterSave;
  let detailStudentOverride;
  let detailScheduleOverride;
  try {
    await term.validate();
    for (const model of Object.values(mongoose.models)) {
      patch(model, "find", () => query([]));
      patch(model, "findOne", () => query(null));
      patch(model, "findById", () => query(null));
      patch(model, "countDocuments", async () => 0);
    }
    patch(User, "findById", userId => {
      if (failStaffRead) throw new Error("Simulated private staff lookup failure");
      return query(users.find(user => String(user._id) === String(userId)) || null);
    });
    patch(Student, "findOne", filter => {
      if (failStudentRead) throw new Error("Simulated private student lookup failure");
      return query(detailStudentOverride || populatedStudent(students.find(student => matches(student, filter))));
    });
    patch(Student, "find", filter => query(students.filter(student => matches(student, filter)).map(populatedStudent)));
    patch(Advisor, "findOne", filter => query(advisors.find(advisor => matches(advisor, filter)) || null));
    patch(Advisor, "exists", async filter => advisors.find(advisor => matches(advisor, filter)) || null);
    patch(AcademicTerm, "findOne", () => query(termConfigured ? activeTerm : null));
    patch(AcademicTerm, "findById", termId => query(termConfigured && String(term._id) === String(termId) ? term : null));
    patch(Schedule, "find", filter => query(detailScheduleOverride || schedules.filter(schedule => matches(schedule, filter))));
    patch(Schedule, "findOne", filter => query(schedules.find(schedule => matches(schedule, filter)) || null));
    patch(SchedulingPreference, "find", filter => {
      if (failDetails) throw new Error("Simulated details refresh failure");
      return query(preferences.filter(record => matches(record, filter)));
    });
    patch(Schedule.prototype, "save", async function () {
      if (failSave) throw new Error("Simulated database failure");
      await this.validate();
      if (schedules.some(schedule => String(schedule.student) === String(this.student) && String(schedule.academicTerm) === String(this.academicTerm))) {
        const error = new Error("Simulated duplicate-key response");
        error.code = 11000;
        throw error;
      }
      this.createdAt = new Date();
      this.updatedAt = this.createdAt;
      schedules.push(this.toObject());
      if (afterSave) await afterSave(this);
      return this;
    });
    process.env.JWT_SECRET = randomUUID();
    const app = express();
    app.use(require("cors")());
    app.use(express.json({ limit: "5mb" }));
    mountApiRoutes(app);
    server = await new Promise(resolve => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = user => jwt.sign({
      id: String(user._id),
      role: user.role
    }, process.env.JWT_SECRET, {
      expiresIn: "1h"
    });
    const userFixture = async (role, input = {}) => {
      const user = new User({
        username: `sample-user-${users.length}`,
        fullName: `Sample User ${users.length}`,
        email: `sample.user.${users.length}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        role,
        passwordHash: "offline-test-fixture",
        ...input
      });
      await user.validate();
      users.push(user.toObject());
      return user;
    };
    const studentFixture = async (input = {}, userInput = {}) => {
      const user = await userFixture("STUDENT", userInput);
      const student = new Student({
        user: user._id,
        studentId: `90-${62000 + students.length}`,
        studentType: "ADVISING",
        gpa: 2,
        currentSemester: 5,
        major: "CS",
        academicStanding: "GOOD_ACADEMIC_STANDING",
        ...input
      });
      await student.validate();
      students.push(student.toObject());
      return {
        student,
        user
      };
    };
    const savePreferences = async (student, input) => {
      const record = new SchedulingPreference({
        student: student._id,
        academicTerm: term._id,
        ...input
      });
      await record.validate();
      preferences.push(record.toObject());
      return record;
    };
    const request = async (student, staff, body = {
      academicTerm: String(term._id)
    }) => {
      const response = await timedFetch(`${baseUrl}/api/advising-students/${encodeURIComponent(student.studentId)}/draft-schedule`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(staff ? {
            Authorization: `Bearer ${token(staff)}`
          } : {})
        },
        body: JSON.stringify(body)
      });
      return {
        status: response.status,
        data: await response.json()
      };
    };
    const advisorUser = await userFixture("ADVISOR");
    advisors.push(new Advisor({
      user: advisorUser._id
    }).toObject());
    const coordinator = await userFixture("COORDINATOR");
    const administrator = await userFixture("ADMINISTRATOR");
    const removed = await userFixture("ADVISOR");
    advisors.push(new Advisor({
      user: removed._id,
      advisingSystemStatus: "REMOVED"
    }).toObject());
    const inactive = await userFixture("COORDINATOR", {
      accountStatus: "INACTIVE"
    });
    const fixture = await studentFixture();
    await check("controlled-model API enforces authentication, staff roles and active membership", async () => {
      for (const [user, expected] of [[null, 401], [fixture.user, 403], [administrator, 403], [removed, 403], [inactive, 403]]) {
        assert.equal((await request(fixture.student, user)).status, expected);
      }
      assert.equal(schedules.length, 0);
    });
    await check("controlled-model API rejects invalid tokens, forged roles, missing membership and disabled Advisors", async () => {
      const missingMembership = await userFixture("ADVISOR");
      const disabledAdvisor = await userFixture("ADVISOR", { accountStatus: "INACTIVE" });
      advisors.push(new Advisor({ user: disabledAdvisor._id }).toObject());
      for (const staff of [missingMembership, disabledAdvisor,
        { _id: administrator._id, role: "COORDINATOR" }, { _id: id(), role: "COORDINATOR" }]) {
        assert.equal((await request(fixture.student, staff)).status, 403);
      }
      const tokens = ["malformed", token(advisorUser) + "x",
        jwt.sign({ id: String(advisorUser._id), role: "ADVISOR" }, process.env.JWT_SECRET, { expiresIn: -1 }),
        jwt.sign({ id: String(advisorUser._id), role: "ADVISOR" }, "a-different-test-secret"),
        jwt.sign({ id: String(advisorUser._id), role: "ADMINISTRATOR" }, process.env.JWT_SECRET),
        jwt.sign({ id: String(id()), role: "COORDINATOR" }, process.env.JWT_SECRET)];
      for (const [index, value] of tokens.entries()) {
        const response = await timedFetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/draft-schedule`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${value}` },
          body: JSON.stringify({ academicTerm: String(term._id) }),
        });
        assert.equal(response.status, index < 4 ? 401 : 403);
        assert.equal(typeof (await response.json()).message, "string");
      }
      assert.equal(schedules.length, 0);
    });
    await check("controlled-model API rejects invalid input and ineligible student references", async () => {
      assert.equal((await request({
        studentId: "invalid"
      }, advisorUser)).status, 400);
      assert.equal((await request(fixture.student, advisorUser, {})).status, 400);
      assert.equal((await request(fixture.student, advisorUser, {
        academicTerm: String(term._id),
        status: "PROCESSED"
      })).status, 400);
      assert.equal((await request({
        studentId: "90-62999"
      }, advisorUser)).status, 404);
      for (const [studentInput, userInput, expected] of [[{
        studentType: "NORMAL"
      }, {}, 404], [{
        enrollmentStatus: "INACTIVE"
      }, {}, 400], [{}, {
        accountStatus: "INACTIVE"
      }, 400]]) {
        const other = await studentFixture(studentInput, userInput);
        assert.equal((await request(other.student, coordinator)).status, expected);
      }
      const mislinked = await studentFixture();
      students.find((student) => String(student._id) === String(mislinked.student._id)).user = administrator._id;
      assert.equal((await request(mislinked.student, coordinator)).status, 404);
      assert.equal(schedules.length, 0);
    });
    await check("controlled-model API applies the adversarial Joi corpus on the actual route without writes", async () => {
      for (const academicTerm of invalidTermValues()) {
        const response = await request(fixture.student, advisorUser, { academicTerm });
        assert.equal(response.status, 400);
        assert.equal(response.data.message, "Invalid request.");
        assert.ok(response.data.errors.some(error => error.field === "academicTerm"));
      }
      for (const field of serverOwnedFields) {
        const response = await request(fixture.student, coordinator, {
          academicTerm: String(term._id), [field]: { $set: { status: "PROCESSED" } },
        });
        assert.equal(response.status, 400, field);
        assert.ok(response.data.errors.some(error => error.field === field));
      }
      assert.equal(schedules.length, 0);
    });
    await check("controlled-model API enforces configured term, stale-term protection and advising dates", async () => {
      termConfigured = false;
      assert.equal((await request(fixture.student, advisorUser)).status, 503);
      termConfigured = true;
      assert.equal((await request(fixture.student, advisorUser, {
        academicTerm: String(id())
      })).status, 409);
      term.advisingStartDate = new Date(now + day);
      assert.equal((await request(fixture.student, advisorUser)).status, 403);
      term.advisingStartDate = new Date(now - 2 * day);
      term.advisingDeadline = new Date(now - day);
      assert.equal((await request(fixture.student, advisorUser)).status, 403);
      term.advisingDeadline = new Date(now + 30 * day);
      await verifyAdvisingDeadline(term._id, term.advisingStartDate);
      await verifyAdvisingDeadline(term._id, term.advisingDeadline);
      await assert.rejects(
        verifyAdvisingDeadline(term._id, new Date(+term.advisingDeadline + 1)),
        { statusCode: 403 }
      );
      assert.equal(schedules.length, 0);
    });
    await check("controlled-model advising deadline is inclusive to the millisecond with optional start", async () => {
      const start = new Date(term.advisingStartDate);
      const end = new Date(term.advisingDeadline);
      await assert.rejects(verifyAdvisingDeadline(term._id, new Date(+start - 1)), { statusCode: 403, code: "PERIOD_NOT_STARTED" });
      for (const date of [start, new Date(+start + 1), new Date(+end - 1), end]) {
        assert.equal(String((await verifyAdvisingDeadline(term._id, date))._id), String(term._id));
      }
      await assert.rejects(verifyAdvisingDeadline(term._id, new Date(+end + 1)), { statusCode: 403, code: "DEADLINE_PASSED" });
      term.advisingStartDate = undefined;
      try { await verifyAdvisingDeadline(term._id, new Date(+start - 1)); }
      finally { term.advisingStartDate = start; }
    });
    await check("controlled-model API creates the server-owned draft without requiring preferences", async () => {
      const response = await request(fixture.student, advisorUser);
      assert.equal(response.status, 201);
      assert.equal(response.data.preferences, null);
      assert.equal(response.data.student.schedule.status, "DRAFT");
      assert.equal(response.data.student.workflow.status, "DRAFT");
      assert.equal(schedules.length, 1);
      assert.equal(schedules[0].registeredCreditHours, 0);
      assert.equal(schedules[0].version, 1);
      assert.deepEqual(schedules[0].entries, []);
      assert.equal(String(schedules[0].lastUpdatedBy), String(advisorUser._id));
    });
    await check("controlled-model API returns latest ranked preferences without changing them", async () => {
      const other = await studentFixture();
      await savePreferences(other.student, {
        lastSubmittedAt: new Date(),
        lastUpdatedAt: new Date(),
        note: "Thursday off",
        preferences: [{
          type: "AVOIDED_DAY",
          value: "SATURDAY",
          priority: 2
        }, {
          type: "DESIRED_DAY_OFF",
          value: "THURSDAY",
          priority: 1
        }]
      });
      const before = JSON.stringify(preferences);
      const response = await request(other.student, coordinator);
      assert.equal(response.status, 201);
      assert.deepEqual(response.data.preferences.items.map(preference => preference.priority), [1, 2]);
      assert.equal(response.data.preferences.note, "Thursday off");
      assert.equal(JSON.stringify(preferences), before);
    });
    await check("controlled-model API handles duplicate-key errors without overwriting schedules", async () => {
      for (const status of scheduleStatuses) {
        schedules[0].status = status;
        const before = JSON.stringify(schedules);
        assert.equal((await request(fixture.student, advisorUser)).status, 409);
        assert.equal(JSON.stringify(schedules), before);
      }
      schedules[0].status = "DRAFT";
    });
    await check("controlled-model API accepts uppercase current-term IDs without creating a new term", async () => {
      const other = await studentFixture();
      const response = await request(other.student, coordinator, { academicTerm: String(term._id).toUpperCase() });
      assert.equal(response.status, 201);
      assert.equal(response.data.academicTerm.id, String(term._id));
      assert.equal(response.data.student.schedule.status, "DRAFT");
    });
    await check("controlled-model API hides private read errors and writes nothing before a safe retry", async () => {
      for (const source of ["staff", "student"]) {
        const other = await studentFixture();
        const before = snapshot(schedules);
        const originalError = console.error;
        const logged = [];
        try {
          console.error = (...args) => { logged.push(args); };
          failStaffRead = source === "staff";
          failStudentRead = source === "student";
          const response = await request(other.student, coordinator);
          assert.equal(response.status, 500);
          assert.equal(response.data.message, "Unable to create the student's draft schedule.");
          assert.equal(JSON.stringify(response.data).includes("Simulated"), false);
          assert.deepEqual(snapshot(schedules), before);
          assert.equal(logged.length, 1);
        } finally {
          failStaffRead = false;
          failStudentRead = false;
          console.error = originalError;
        }
        assert.equal((await request(other.student, coordinator)).status, 201);
      }
    });
    await check("controlled-model API hides internal write errors and permits a safe retry", async () => {
      const other = await studentFixture();
      const originalError = console.error;
      const logged = [];
      try {
        console.error = (...args) => {
          logged.push(args);
        };
        failSave = true;
        const response = await request(other.student, coordinator);
        assert.equal(response.status, 500);
        assert.equal(response.data.message, "Unable to create the student's draft schedule.");
        assert.equal(JSON.stringify(response.data).includes("Simulated database failure"), false);
        assert.equal(logged.length, 1);
      } finally {
        failSave = false;
        console.error = originalError;
      }
      assert.equal((await request(other.student, coordinator)).status, 201);
    });
    await check("controlled-model API acknowledges a saved draft when the details refresh fails", async () => {
      const other = await studentFixture();
      const before = schedules.length;
      const originalError = console.error;
      const logged = [];
      try {
        console.error = (...args) => { logged.push(args); };
        failDetails = true;
        const response = await request(other.student, coordinator);
        assert.equal(response.status, 201);
        assert.match(response.data.message, /created successfully.*Reload/);
        const saved = schedules.find(schedule => String(schedule.student) === String(other.student._id));
        assert.deepEqual(response.data.schedule, {
          scheduleId: String(saved._id),
          scheduleType: "ADVISING",
          status: "DRAFT",
          registeredCreditHours: 0,
        });
        assert.equal(schedules.length, before + 1);
        assert.equal(JSON.stringify(response.data).includes("Simulated details refresh failure"), false);
        assert.equal(logged.length, 1);
      } finally {
        failDetails = false;
        console.error = originalError;
      }
      assert.equal((await request(other.student, coordinator)).status, 409);
      assert.equal(schedules.length, before + 1);
    });
    await check("controlled-model API acknowledges the saved draft if the active term changes or disappears after saving", async () => {
      const newerTerm = new AcademicTerm({ ...term.toObject(), _id: id(), academicYear: "2027/2028" });
      await newerTerm.validate();
      for (const nextTerm of [newerTerm, null]) {
        const other = await studentFixture();
        const before = schedules.length;
        afterSave = () => { activeTerm = nextTerm; termConfigured = Boolean(nextTerm); };
        let response;
        try { response = await request(other.student, coordinator); }
        finally { afterSave = undefined; activeTerm = term; termConfigured = true; }
        assert.equal(response.status, 201);
        assert.match(response.data.message, /created successfully.*Reload/);
        assert.equal(response.data.student, undefined);
        assert.equal(response.data.preferences, undefined);
        assert.equal(response.data.academicTerm, undefined);
        assert.equal(schedules.length, before + 1);
        const saved = schedules.find(schedule => String(schedule.student) === String(other.student._id));
        assert.equal(response.data.schedule.scheduleId, String(saved._id));
        assert.equal(String(saved.academicTerm), String(term._id));
        assert.equal((await request(other.student, coordinator)).status, 409);
      }
    });
    await check("controlled-model API never returns a different student or schedule after a committed creation", async () => {
      for (const mismatch of ["student", "schedule"]) {
        const other = await studentFixture();
        afterSave = draft => {
          if (mismatch === "student") {
            detailStudentOverride = { ...populatedStudent(students.find(student => String(student._id) === String(other.student._id))), _id: id() };
          } else { detailScheduleOverride = [{ ...draft.toObject(), _id: id() }]; }
        };
        let response;
        try { response = await request(other.student, coordinator); }
        finally { afterSave = undefined; detailStudentOverride = undefined; detailScheduleOverride = undefined; }
        const saved = schedules.find(schedule => String(schedule.student) === String(other.student._id));
        assert.equal(response.status, 201);
        assert.match(response.data.message, /created successfully.*Reload/);
        assert.equal(response.data.student, undefined);
        assert.equal(response.data.preferences, undefined);
        assert.equal(response.data.schedule.scheduleId, String(saved._id));
        assert.equal((await request(other.student, coordinator)).status, 409);
      }
    });
    await check("controlled-model API preserves draft visibility and existing directory filters", async () => {
      const get = async (endpoint, user) => {
        const response = await timedFetch(`${baseUrl}${endpoint}`, {
          headers: { Authorization: `Bearer ${token(user)}` },
        });
        return { status: response.status, data: await response.json() };
      };
      for (const endpoint of ["/api/schedules/me/current", "/api/schedules/me/registered-courses", "/api/schedules/me/current/pdf"]) {
        assert.equal((await get(endpoint, fixture.user)).status, 403);
      }
      for (const staff of [advisorUser, coordinator, administrator]) {
        const response = await get(`/api/schedules/${fixture.student.studentId}/current`, staff);
        assert.equal(response.status, 200);
        assert.equal(response.data.status, "DRAFT");
        assert.deepEqual(response.data.courses, []);
      }
      const response = await get(`/api/advising-students?scheduleStatus=DRAFT&search=${fixture.student.studentId}`, advisorUser);
      assert.equal(response.status, 200);
      assert.equal(response.data.count, 1);
      assert.equal(response.data.students[0].workflow.status, "DRAFT");
    });
    if (process.argv.includes("--ui-offline")) {
      const {
        runAdvisingDraftUi
      } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteAdvisingDraft.mjs")));
      await runAdvisingDraftUi({
        baseUrl,
        term,
        advisorUser,
        coordinator,
        administrator,
        studentFixture,
        token,
        check,
        create: (student, staff = advisorUser) => request(student, staff),
        savePreferences
      });
    }
  } finally {
    try { await closeServer(server); }
    finally {
      for (const restore of originals.reverse()) restore();
      if (originalSecret === undefined) delete process.env.JWT_SECRET;else process.env.JWT_SECRET = originalSecret;
    }
  }
}
async function integrationChecks() {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
  // 37 ASCII bytes, below Atlas's 38-byte database-name limit.
  const databaseName = `devs1_req62_test_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const originalSecret = process.env.JWT_SECRET;
  let server;
  let ownsDatabase = false;
  let failure;
  const assertOwnedDatabase = () => {
    assert.equal(ownsDatabase, true, "Refusing cleanup without verified empty initial state.");
    assert.equal(mongoose.connection.name, databaseName);
    assert.match(databaseName, /^devs1_req62_test_[a-f0-9]{20}$/);
  };
  try {
    await mongoose.connect(uri, {
      dbName: databaseName,
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 20000,
      waitQueueTimeoutMS: 10000,
      maxPoolSize: 20,
      // Registered models must not create anything before ownership is checked.
      autoCreate: false,
      autoIndex: false,
    });
    assert.equal(mongoose.connection.name, databaseName);
    assert.ok(Buffer.byteLength(databaseName, "utf8") <= 38);
    assert.deepEqual(await mongoose.connection.db.listCollections({}, { nameOnly: true, maxTimeMS: 10000 }).toArray(), [],
      "The generated test database already exists; refusing to seed or remove it.");
    ownsDatabase = true;
    console.log(`Isolated test database: ${databaseName}`);
    // Await every initialization before cleanup. A timeout race alone would
    // leave uncancelled collection/index writes running during removal.
    // Driver selection/socket/queue and each command have their own bounds.
    const initializations = await Promise.allSettled(Object.values(mongoose.models).map(async model => {
      await model.createCollection({ maxTimeMS: 20000 });
      await model.createIndexes({ maxTimeMS: 20000 });
    }));
    const initializationErrors = initializations.filter(result => result.status === "rejected").map(result => result.reason);
    if (initializationErrors.length) throw new AggregateError(initializationErrors, "Test database initialization failed.");
    await check("MongoDB has the actual unique student/term schedule index", async () => {
      const indexes = await Schedule.collection.listIndexes({ maxTimeMS: 10000 }).toArray();
      assert.ok(indexes.some(index => index.unique === true &&
        JSON.stringify(index.key) === JSON.stringify({ student: 1, academicTerm: 1 })),
      "A real unique student/term index is required for draft concurrency protection.");
    });
    process.env.JWT_SECRET = randomUUID();
    const app = express();
    app.use(require("cors")());
    app.use(express.json({ limit: "5mb" }));
    mountApiRoutes(app);
    server = await new Promise(resolve => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = user => jwt.sign({
      id: String(user._id),
      role: user.role
    }, process.env.JWT_SECRET, {
      expiresIn: "1h"
    });
    const request = async (url, user, body, method = body === undefined ? "GET" : "POST") => {
      const response = await timedFetch(`${baseUrl}${url}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(user ? {
            Authorization: `Bearer ${token(user)}`
          } : {})
        },
        ...(body !== undefined ? {
          body: JSON.stringify(body)
        } : {})
      });
      return {
        status: response.status,
        data: await response.json()
      };
    };
    let nextUser = 0;
    const userFixture = async (role, options = {}) => {
      nextUser += 1;
      return User.create({
        username: `sample-user-${nextUser}`,
        fullName: `Sample User ${nextUser}`,
        email: `sample.user.${nextUser}@${role === "STUDENT" ? "student.guc.edu.eg" : "guc.edu.eg"}`,
        passwordHash: "isolated-test-fixture",
        role,
        ...options
      });
    };
    let nextStudent = 62000;
    const studentFixture = async (options = {}, userOptions = {}) => {
      const user = await userFixture("STUDENT", userOptions);
      nextStudent += 1;
      const student = await Student.create({
        user: user._id,
        studentId: `90-${nextStudent}`,
        studentType: "ADVISING",
        faculty: "MET",
        major: "CS",
        gpa: 2,
        currentSemester: 5,
        academicStanding: "GOOD_ACADEMIC_STANDING",
        ...options
      });
      return {
        student,
        user
      };
    };
    const advisorUser = await userFixture("ADVISOR");
    const advisor = await Advisor.create({
      user: advisorUser._id
    });
    const otherAdvisorUser = await userFixture("ADVISOR");
    const otherAdvisor = await Advisor.create({
      user: otherAdvisorUser._id
    });
    const coordinator = await userFixture("COORDINATOR");
    const administrator = await userFixture("ADMINISTRATOR");
    const removedUser = await userFixture("ADVISOR");
    await Advisor.create({
      user: removedUser._id,
      advisingSystemStatus: "REMOVED"
    });
    const inactiveStaff = await userFixture("COORDINATOR", {
      accountStatus: "INACTIVE"
    });
    await check("creation without a configured academic term is rejected without a write", async () => {
      const fixture = await studentFixture();
      const response = await request(`/api/advising-students/${fixture.student.studentId}/draft-schedule`, coordinator, {
        academicTerm: String(id())
      });
      assert.equal(response.status, 503);
      assert.equal(await Schedule.countDocuments({
        student: fixture.student._id
      }), 0);
    });
    const now = Date.now();
    const day = 86400000;
    const term = await AcademicTerm.create({
      academicYear: "2026/2027",
      season: "WINTER",
      termStartDate: new Date(now - 10 * day),
      termEndDate: new Date(now + 180 * day),
      teachingStartDate: new Date(now - 5 * day),
      teachingEndDate: new Date(now + 150 * day),
      registrationStartDate: new Date(now - 10 * day),
      registrationEndDate: new Date(now + 10 * day),
      advisingStartDate: new Date(now - day),
      advisingDeadline: new Date(now + 30 * day),
      wholeScheduleSwapDeadline: new Date(now + 30 * day)
    });
    const priorTermData = { ...term.toObject(), _id: id(), academicYear: "2025/2026" };
    for (const field of ["termStartDate", "termEndDate", "teachingStartDate", "teachingEndDate",
      "registrationStartDate", "registrationEndDate", "advisingStartDate", "advisingDeadline", "wholeScheduleSwapDeadline"]) {
      priorTermData[field] = new Date(+priorTermData[field] - 370 * day);
    }
    const priorTerm = await AcademicTerm.create(priorTermData);
    const body = {
      academicTerm: String(term._id)
    };
    const create = (student, staff = advisorUser, input = body) => request(`/api/advising-students/${encodeURIComponent(student.studentId)}/draft-schedule`, staff, input);
    const course = await Course.create({
      code: "TEST 101",
      name: "Foundations of Computing",
      courseType: "CORE",
      majors: ["CS"],
      recommendedSemester: 5,
      offeringSeasons: ["WINTER"],
      creditHours: 2,
      lectureHours: 2
    });
    const offering = await CourseOffering.create({
      course: course._id,
      academicTerm: term._id,
      publicationStatus: "PUBLISHED",
      eligibleGroups: [{
        major: "CS",
        semester: 5,
        studyGroup: "1"
      }],
      groups: [{
        type: "LECTURE",
        major: "CS",
        groupNumber: 1,
        day: "SUNDAY",
        startTime: "08:15",
        endTime: "09:45",
        room: "H1",
        maximumCapacity: 30,
        assignedStudentCount: 1
      }]
    });
    const entry = {
      course: course._id,
      courseOffering: offering._id,
      lectureGroupNumber: 1,
      creditHours: 2,
      isMandatory: true
    };
    const template = await StandardScheduleTemplate.create({
      academicTerm: term._id,
      major: "CS",
      semester: 5,
      studyGroup: "1",
      groupNumber: 1,
      publicationStatus: "PUBLISHED",
      courses: [entry],
      registeredCreditHours: 2
    });
    const normal = await studentFixture({
      studentType: "NORMAL",
      studyGroup: "1"
    });
    const normalSchedule = await Schedule.create({
      student: normal.student._id,
      academicTerm: term._id,
      scheduleType: "STANDARD",
      status: "PROCESSED",
      standardScheduleTemplate: template._id,
      entries: [entry],
      registeredCreditHours: 2
    });
    const protectedDocuments = JSON.stringify(await Promise.all([Student.find().sort({
      _id: 1
    }).lean(), CourseOffering.findById(offering._id).lean(), Schedule.findById(normalSchedule._id).lean(), StandardScheduleTemplate.findById(template._id).lean()]));
    const noPreferences = await studentFixture();
    await AdvisorAssignment.create({
      student: noPreferences.student._id,
      advisor: otherAdvisor._id
    });
    await check("API rejects unauthenticated, student, administrator, removed and inactive staff", async () => {
      for (const [user, expected] of [[null, 401], [noPreferences.user, 403], [administrator, 403], [removedUser, 403], [inactiveStaff, 403], [{
        _id: id(),
        role: "COORDINATOR"
      }, 403], [{
        _id: administrator._id,
        role: "COORDINATOR"
      }, 403]]) {
        assert.equal((await create(noPreferences.student, user)).status, expected);
      }
      assert.equal(await Schedule.countDocuments({
        student: noPreferences.student._id
      }), 0);
    });
    await check("persisted authorization rejects missing membership, disabled Advisors and invalid JWTs without writes", async () => {
      const missing = await userFixture("ADVISOR");
      const disabled = await userFixture("ADVISOR", { accountStatus: "INACTIVE" });
      await Advisor.create({ user: disabled._id });
      for (const staff of [missing, disabled]) assert.equal((await create(noPreferences.student, staff)).status, 403);
      const tokens = ["invalid.jwt", token(advisorUser) + "tampered",
        jwt.sign({ id: String(advisorUser._id), role: "ADVISOR" }, process.env.JWT_SECRET, { expiresIn: -1 }),
        jwt.sign({ id: String(advisorUser._id), role: "ADVISOR" }, "wrong-secret")];
      for (const value of tokens) {
        const response = await timedFetch(`${baseUrl}/api/advising-students/${noPreferences.student.studentId}/draft-schedule`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${value}` }, body: JSON.stringify(body),
        });
        assert.equal(response.status, 401);
        assert.equal(typeof (await response.json()).message, "string");
      }
      assert.equal(await Schedule.countDocuments({ student: noPreferences.student._id }), 0);
    });
    await check("route invokes Joi and rejects mass assignment before any write", async () => {
      assert.equal((await request("/api/advising-students/invalid/draft-schedule", advisorUser, body)).status, 400);
      for (const input of [{}, {
        academicTerm: "invalid"
      }, {
        ...body,
        status: "PROCESSED"
      }, {
        ...body,
        entries: [entry]
      }, {
        ...body,
        student: normal.student._id
      }, {
        ...body,
        preferences: []
      }]) {
        assert.equal((await create(noPreferences.student, advisorUser, input)).status, 400);
      }
      assert.equal(await Schedule.countDocuments({
        student: noPreferences.student._id
      }), 0);
    });
    await check("database-backed routes reject the full malformed and mass-assignment corpus before persistence", async () => {
      const before = snapshot(await Schedule.find().sort({ _id: 1 }).lean());
      for (const academicTerm of invalidTermValues()) {
        const response = await create(noPreferences.student, coordinator, { academicTerm });
        assert.equal(response.status, 400, JSON.stringify(academicTerm));
        assert.ok(response.data.errors.some(error => error.field === "academicTerm"));
      }
      for (const field of serverOwnedFields) {
        const response = await create(noPreferences.student, advisorUser, { ...body, [field]: { $ne: null } });
        assert.equal(response.status, 400, field);
        assert.ok(response.data.errors.some(error => error.field === field));
      }
      assert.deepEqual(snapshot(await Schedule.find().sort({ _id: 1 }).lean()), before);
    });
    await check("malformed, primitive, array and oversized transport bodies are rejected without database writes", async () => {
      const before = snapshot(await Schedule.find().sort({ _id: 1 }).lean());
      const cases = [["", 400], ["{", 400], ["null", 400], ["7", 400], ['"text"', 400], ["[]", 400],
        [JSON.stringify([body]), 400], [JSON.stringify({ ...body, padding: "x".repeat(110000) }), 400],
        [JSON.stringify({ ...body, padding: "x".repeat(5 * 1024 * 1024 + 1024) }), 413]];
      for (const [rawBody, expected] of cases) {
        const response = await timedFetch(`${baseUrl}/api/advising-students/${noPreferences.student.studentId}/draft-schedule`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token(advisorUser)}` }, body: rawBody,
        });
        assert.equal(response.status, expected);
        // Express parser errors need not share the application's Joi JSON body.
        await response.text();
      }
      assert.deepEqual(snapshot(await Schedule.find().sort({ _id: 1 }).lean()), before);
    });
    await check("normal, nonexistent, inactive and orphaned students cannot receive drafts", async () => {
      const inactive = await studentFixture({
        enrollmentStatus: "INACTIVE"
      });
      const disabled = await studentFixture({}, {
        accountStatus: "INACTIVE"
      });
      const orphan = await Student.create({
        ...noPreferences.student.toObject(),
        _id: id(),
        user: id(),
        studentId: "90-62998"
      });
      for (const [student, expected] of [[normal.student, 404], [{
        studentId: "90-62999"
      }, 404], [inactive.student, 400], [disabled.student, 400], [orphan, 404]]) {
        assert.equal((await create(student)).status, expected);
      }
    });
    await check("a mislinked student account cannot create a draft or alter another student's existing schedule", async () => {
      const fixture = await studentFixture();
      fixture.student.user = administrator._id;
      await fixture.student.save();
      const before = snapshot(await Schedule.find().sort({ _id: 1 }).lean());
      assert.equal((await create(fixture.student)).status, 404);
      assert.deepEqual(snapshot(await Schedule.find().sort({ _id: 1 }).lean()), before);
    });
    await check("draft creation enforces term identity, advising start and deadline", async () => {
      assert.equal((await create(noPreferences.student, advisorUser, {
        academicTerm: String(id())
      })).status, 409);
      term.advisingStartDate = new Date(now + day);
      await term.save();
      assert.equal((await create(noPreferences.student)).status, 403);
      term.advisingStartDate = new Date(now - 2 * day);
      term.advisingDeadline = new Date(now - day);
      await term.save();
      assert.equal((await create(noPreferences.student)).status, 403);
      term.advisingDeadline = new Date(now + 30 * day);
      await term.save();
      await verifyAdvisingDeadline(term._id, term.advisingStartDate);
      await verifyAdvisingDeadline(term._id, term.advisingDeadline);
      await assert.rejects(verifyAdvisingDeadline(term._id, new Date(+term.advisingDeadline + 1)), {
        statusCode: 403
      });
      assert.equal(await Schedule.countDocuments({
        student: noPreferences.student._id
      }), 0);
    });
    await check("persisted advising dates enforce exact millisecond boundaries and optional start dates", async () => {
      const start = new Date(term.advisingStartDate);
      const end = new Date(term.advisingDeadline);
      await assert.rejects(verifyAdvisingDeadline(term._id, new Date(+start - 1)), { statusCode: 403, code: "PERIOD_NOT_STARTED" });
      for (const date of [start, new Date(+start + 1), new Date(+end - 1), end]) {
        assert.equal(String((await verifyAdvisingDeadline(term._id, date))._id), String(term._id));
      }
      await assert.rejects(verifyAdvisingDeadline(term._id, new Date(+end + 1)), { statusCode: 403, code: "DEADLINE_PASSED" });
      term.advisingStartDate = undefined;
      try { await term.save(); await verifyAdvisingDeadline(term._id, new Date(+start - 1)); }
      finally { term.advisingStartDate = start; await term.save(); }
    });
    await check("Advisor creates a persisted empty DRAFT without preferences for another Advisor's student", async () => {
      const response = await create(noPreferences.student);
      assert.equal(response.status, 201);
      assert.equal(response.data.preferences, null);
      assert.equal(response.data.student.schedule.status, "DRAFT");
      assert.equal(response.data.student.workflow.status, "DRAFT");
      const draft = await Schedule.findById(response.data.student.schedule.scheduleId).lean();
      assert.equal(String(draft.student), String(noPreferences.student._id));
      assert.equal(String(draft.academicTerm), String(term._id));
      assert.equal(String(draft.lastUpdatedBy), String(advisorUser._id));
      assert.equal(draft.scheduleType, "ADVISING");
      assert.equal(draft.version, 1);
      assert.equal(draft.registeredCreditHours, 0);
      assert.deepEqual(draft.entries, []);
      assert.equal(draft.standardScheduleTemplate, undefined);
      assert.equal(await SchedulingPreference.countDocuments({
        student: draft.student
      }), 0);
    });
    await check("an unassigned active DMET student can receive an empty draft from a Coordinator", async () => {
      const fixture = await studentFixture({ major: "DMET" });
      assert.equal(await AdvisorAssignment.countDocuments({ student: fixture.student._id }), 0);
      const response = await create(fixture.student, coordinator);
      assert.equal(response.status, 201);
      assert.equal(response.data.student.major, "DMET");
      assert.equal(response.data.student.advisor, null);
      assert.equal(response.data.preferences, null);
      const draft = await Schedule.findById(response.data.student.schedule.scheduleId).lean();
      assert.equal(String(draft.student), String(fixture.student._id));
      assert.equal(String(draft.lastUpdatedBy), String(coordinator._id));
      assert.deepEqual(draft.entries, []);
      assert.equal(draft.registeredCreditHours, 0);
    });
    const withPreferences = await studentFixture();
    const preferences = await SchedulingPreference.create({
      student: withPreferences.student._id,
      academicTerm: term._id,
      lastSubmittedAt: new Date(now - day),
      lastUpdatedAt: new Date(now),
      note: "Please keep Thursday free.",
      preferences: [{
        type: "AVOIDED_DAY",
        value: "SATURDAY",
        priority: 2
      }, {
        type: "DESIRED_DAY_OFF",
        value: "THURSDAY",
        priority: 1
      }]
    });
    await check("Coordinator creates a draft with latest optional preferences displayed in priority order", async () => {
      const response = await create(withPreferences.student, coordinator);
      assert.equal(response.status, 201);
      assert.deepEqual(response.data.preferences.items.map(item => item.priority), [1, 2]);
      assert.equal(response.data.preferences.note, preferences.note);
      assert.equal(response.data.preferences.updatedAt, preferences.lastUpdatedAt.toISOString());
      assert.equal(String((await Schedule.findOne({
        student: withPreferences.student._id
      })).lastUpdatedBy), String(coordinator._id));
      assert.deepEqual(await SchedulingPreference.findById(preferences._id).lean(), preferences.toObject());
    });
    await check("preferences from another student or term are never displayed or modified during creation", async () => {
      const target = await studentFixture();
      const other = await studentFixture();
      const otherPreferences = await SchedulingPreference.create({ student: other.student._id, academicTerm: term._id,
        preferences: [{ type: "DESIRED_DAY_OFF", value: "THURSDAY", priority: 1 }], note: "Private other student note" });
      const priorPreferences = await SchedulingPreference.create({ student: target.student._id, academicTerm: priorTerm._id,
        preferences: [{ type: "AVOIDED_DAY", value: "SATURDAY", priority: 1 }], note: "Previous term note" });
      const ids = [otherPreferences._id, priorPreferences._id];
      const before = snapshot(await SchedulingPreference.find({ _id: { $in: ids } }).sort({ _id: 1 }).lean());
      const response = await create(target.student);
      assert.equal(response.status, 201);
      assert.equal(response.data.preferences, null);
      assert.equal(JSON.stringify(response.data).includes("Private other student note"), false);
      assert.equal(JSON.stringify(response.data).includes("Previous term note"), false);
      assert.deepEqual(snapshot(await SchedulingPreference.find({ _id: { $in: ids } }).sort({ _id: 1 }).lean()), before);
    });
    await check("maximum valid submitted preferences and notes remain intact through draft creation", async () => {
      const fixture = await studentFixture();
      const types = SchedulingPreference.schema.path("preferences").schema.path("type").enumValues;
      const values = ["SUNDAY", "THURSDAY", { start: "08:15", end: "09:45" },
        { day: "TUESDAY", start: "14:00", end: "15:30" },
        { courseCode: course.code, componentType: "LECTURE", groupNumber: 1 }, "SATURDAY"];
      const items = Array.from({ length: 50 }, (_, index) => ({ type: types[index % types.length],
        value: values[index % values.length], priority: 50 - index }));
      const maximumNote = ("Student preference ملاحظة <script>window.bad=true</script> " + "x".repeat(2000)).slice(0, 2000);
      for (const input of [{ preferences: [...items, items[0]], note: maximumNote },
        { preferences: items, note: maximumNote + "x" }]) {
        assert.equal((await request("/api/advising-students/me/scheduling-preferences", fixture.user, input)).status, 400);
      }
      assert.equal(await SchedulingPreference.countDocuments({ student: fixture.student._id }), 0);
      const submitted = await request("/api/advising-students/me/scheduling-preferences", fixture.user,
        { preferences: items, note: maximumNote });
      assert.equal(submitted.status, 200);
      const before = await SchedulingPreference.findOne({ student: fixture.student._id, academicTerm: term._id }).lean();
      assert.equal(before.preferences.length, 50);
      assert.equal(before.note.length, 2000);
      const response = await create(fixture.student, coordinator);
      assert.equal(response.status, 201);
      assert.equal(response.data.preferences.note, maximumNote);
      assert.deepEqual(response.data.preferences.items, snapshot(before.preferences));
      assert.deepEqual(response.data.preferences.items.map(item => item.priority), Array.from({ length: 50 }, (_, index) => index + 1));
      assert.deepEqual(await SchedulingPreference.findById(before._id).lean(), before);
    });
    await check("equal preference priorities preserve submitted ordering and do not constrain an empty draft", async () => {
      const fixture = await studentFixture();
      const preference = await SchedulingPreference.create({ student: fixture.student._id, academicTerm: term._id,
        preferences: [{ type: "PREFERRED_DAY", value: "SUNDAY", priority: 2 },
          { type: "AVOIDED_DAY", value: "SUNDAY", priority: 2 }], note: "Conflicting advice remains optional" });
      const before = await SchedulingPreference.findById(preference._id).lean();
      const response = await create(fixture.student);
      assert.equal(response.status, 201);
      assert.deepEqual(response.data.preferences.items.map(item => item.type), ["PREFERRED_DAY", "AVOIDED_DAY"]);
      const saved = await Schedule.findById(response.data.student.schedule.scheduleId).lean();
      assert.deepEqual(saved.entries, []);
      assert.equal(saved.registeredCreditHours, 0);
      assert.deepEqual(await SchedulingPreference.findById(preference._id).lean(), before);
    });
    await check("an empty preference list and a pending removal do not block opening a draft", async () => {
      const fixture = await studentFixture();
      await SchedulingPreference.create({
        student: fixture.student._id,
        academicTerm: term._id,
        preferences: [],
        note: "Morning classes, please."
      });
      await MandatoryCourseRemovalRequest.create({
        student: fixture.student._id,
        advisor: advisor._id,
        course: course._id,
        reasonType: "OTHER",
        reason: "Existing pending request"
      });
      const response = await create(fixture.student);
      assert.equal(response.status, 201);
      assert.deepEqual(response.data.preferences.items, []);
      assert.equal(response.data.student.schedule.status, "DRAFT");
      assert.equal(response.data.student.workflow.waitingOn, "COORDINATOR");
    });
    await check("repeated creation never overwrites a schedule in any lifecycle status", async () => {
      for (const status of scheduleStatuses) {
        const fixture = await studentFixture();
        const existing = await Schedule.create({
          student: fixture.student._id,
          academicTerm: term._id,
          scheduleType: "ADVISING",
          status,
          entries: [entry],
          registeredCreditHours: 2,
          version: 3
        });
        const before = await Schedule.findById(existing._id).lean();
        assert.equal((await create(fixture.student)).status, 409);
        assert.deepEqual(await Schedule.findById(existing._id).lean(), before);
      }
    });
    await check("an existing STANDARD schedule blocks draft creation without overwriting its template or entries", async () => {
      const fixture = await studentFixture();
      const existing = await Schedule.create({ student: fixture.student._id, academicTerm: term._id,
        scheduleType: "STANDARD", standardScheduleTemplate: template._id, status: "PROCESSED",
        entries: [entry], registeredCreditHours: 2, version: 7, lastUpdatedBy: coordinator._id });
      const before = await Schedule.findById(existing._id).lean();
      assert.equal((await create(fixture.student)).status, 409);
      assert.deepEqual(await Schedule.findById(existing._id).lean(), before);
      assert.equal(await Schedule.countDocuments({ student: fixture.student._id, academicTerm: term._id }), 1);
    });
    await check("uppercase current-term IDs create a separate draft while preserving a previous-term draft", async () => {
      const fixture = await studentFixture();
      const old = await Schedule.create({ student: fixture.student._id, academicTerm: priorTerm._id,
        scheduleType: "ADVISING", status: "DRAFT", entries: [], registeredCreditHours: 0, version: 9 });
      const before = await Schedule.findById(old._id).lean();
      assert.equal((await create(fixture.student, coordinator, { academicTerm: String(priorTerm._id) })).status, 409);
      const response = await create(fixture.student, coordinator, { academicTerm: String(term._id).toUpperCase() });
      assert.equal(response.status, 201);
      assert.equal(response.data.academicTerm.id, String(term._id));
      assert.equal(response.data.student.schedule.status, "DRAFT");
      assert.deepEqual(await Schedule.findById(old._id).lean(), before);
      assert.equal(await Schedule.countDocuments({ student: fixture.student._id }), 2);
    });
    await check("parallel Advisor/Coordinator submissions create exactly one draft", async () => {
      const fixture = await studentFixture();
      const responses = await Promise.all([create(fixture.student, advisorUser), create(fixture.student, coordinator)]);
      assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
      assert.equal(await Schedule.countDocuments({
        student: fixture.student._id,
        academicTerm: term._id
      }), 1);
    });
    await check("32 simultaneous Advisor/Coordinator requests persist exactly one complete draft", async () => {
      const fixture = await studentFixture();
      const actors = [advisorUser, coordinator, otherAdvisorUser];
      const responses = await Promise.all(Array.from({ length: 32 }, (_, index) => create(fixture.student, actors[index % actors.length])));
      assert.equal(responses.filter(response => response.status === 201).length, 1);
      assert.equal(responses.filter(response => response.status === 409).length, 31);
      const persisted = await Schedule.find({ student: fixture.student._id, academicTerm: term._id }).lean();
      assert.equal(persisted.length, 1);
      assert.equal(responses.find(response => response.status === 201).data.student.schedule.scheduleId, String(persisted[0]._id));
      assert.equal(persisted[0].status, "DRAFT");
      assert.equal(persisted[0].scheduleType, "ADVISING");
      assert.equal(persisted[0].registeredCreditHours, 0);
      assert.equal(persisted[0].version, 1);
      assert.deepEqual(persisted[0].entries, []);
      assert.ok(actors.some(actor => String(actor._id) === String(persisted[0].lastUpdatedBy)));
      const before = snapshot(persisted[0]);
      assert.equal((await create(fixture.student, coordinator)).status, 409);
      assert.deepEqual(snapshot(await Schedule.findById(persisted[0]._id).lean()), before);
    });
    await check("concurrent creation for eight different students never crosses ownership or preferences", async () => {
      const fixtures = [];
      for (let index = 0; index < 8; index += 1) fixtures.push(await studentFixture());
      const responses = await Promise.all(fixtures.map((fixture, index) => create(fixture.student, index % 2 ? advisorUser : coordinator)));
      for (const [index, response] of responses.entries()) {
        assert.equal(response.status, 201);
        const saved = await Schedule.findById(response.data.student.schedule.scheduleId).lean();
        assert.equal(String(saved.student), String(fixtures[index].student._id));
        assert.equal(response.data.student.studentId, fixtures[index].student.studentId);
        assert.equal(response.data.preferences, null);
        assert.equal(await Schedule.countDocuments({ student: fixtures[index].student._id, academicTerm: term._id }), 1);
      }
    });
    await check("MongoDB rejects direct duplicate saves and invalid documents without corrupting the existing draft", async () => {
      const saved = await Schedule.findOne({ student: noPreferences.student._id, academicTerm: term._id }).lean();
      const before = snapshot(saved);
      await assert.rejects(Schedule.create({ ...saved, _id: id() }), error => error.code === 11000);
      assert.equal(await Schedule.countDocuments({ student: noPreferences.student._id, academicTerm: term._id }), 1);
      assert.deepEqual(snapshot(await Schedule.findById(saved._id).lean()), before);
      for (const change of [{ student: null }, { status: "INVALID" }, { registeredCreditHours: -1 },
        { entries: [{ course: course._id, courseOffering: offering._id, creditHours: -1 }] }]) {
        await assert.rejects(Schedule.create({ ...saved, _id: id(), ...change }), { name: "ValidationError" });
      }
      assert.equal(await Schedule.countDocuments({ student: noPreferences.student._id, academicTerm: term._id }), 1);
    });
    await check("injected pre-save database failure leaves no draft and a retry persists exactly once", async () => {
      const fixture = await studentFixture();
      const originalSave = Schedule.prototype.save;
      const originalError = console.error;
      const logged = [];
      let response;
      try {
        console.error = (...args) => { logged.push(args); };
        Schedule.prototype.save = function (...args) {
          if (String(this.student) === String(fixture.student._id)) throw new Error("Injected private database write failure");
          return originalSave.apply(this, args);
        };
        response = await create(fixture.student, coordinator);
      } finally { Schedule.prototype.save = originalSave; console.error = originalError; }
      assert.equal(response.status, 500);
      assert.equal(response.data.message, "Unable to create the student's draft schedule.");
      assert.equal(JSON.stringify(response.data).includes("Injected"), false);
      assert.equal(logged.length, 1);
      assert.equal(await Schedule.countDocuments({ student: fixture.student._id }), 0);
      assert.equal((await create(fixture.student, coordinator)).status, 201);
      assert.equal(await Schedule.countDocuments({ student: fixture.student._id }), 1);
    });
    await check("a committed draft survives an injected details-read failure and returns the saved fallback", async () => {
      const fixture = await studentFixture();
      const originalFind = SchedulingPreference.find;
      const originalError = console.error;
      const logged = [];
      let response;
      try {
        console.error = (...args) => { logged.push(args); };
        SchedulingPreference.find = function (filter, ...args) {
          if (String(filter.student) === String(fixture.student._id)) throw new Error("Injected private preference read failure");
          return originalFind.call(this, filter, ...args);
        };
        response = await create(fixture.student);
      } finally { SchedulingPreference.find = originalFind; console.error = originalError; }
      assert.equal(response.status, 201);
      assert.match(response.data.message, /created successfully.*Reload/);
      assert.equal(JSON.stringify(response.data).includes("Injected"), false);
      const saved = await Schedule.findOne({ student: fixture.student._id }).lean();
      assert.equal(response.data.schedule.scheduleId, String(saved._id));
      assert.equal(response.data.student, undefined);
      assert.equal(logged.length, 1);
      assert.equal((await create(fixture.student)).status, 409);
      assert.equal(await Schedule.countDocuments({ student: fixture.student._id }), 1);
    });
    await check("an unknown write acknowledgement is recoverable by retry and reload without duplicate persistence", async () => {
      const fixture = await studentFixture();
      const originalSave = Schedule.prototype.save;
      const originalError = console.error;
      const logged = [];
      let response;
      try {
        console.error = (...args) => { logged.push(args); };
        Schedule.prototype.save = async function (...args) {
          const result = await originalSave.apply(this, args);
          if (String(this.student) === String(fixture.student._id)) throw new Error("Injected lost write acknowledgement after commit");
          return result;
        };
        response = await create(fixture.student);
      } finally { Schedule.prototype.save = originalSave; console.error = originalError; }
      assert.equal(response.status, 500);
      assert.equal(JSON.stringify(response.data).includes("Injected"), false);
      assert.equal(logged.length, 1);
      const saved = await Schedule.findOne({ student: fixture.student._id }).lean();
      assert.ok(saved);
      assert.equal((await create(fixture.student)).status, 409);
      assert.equal(await Schedule.countDocuments({ student: fixture.student._id }), 1);
      assert.deepEqual(await Schedule.findById(saved._id).lean(), saved);
      const reloaded = await request(`/api/advising-students/${fixture.student.studentId}`, advisorUser);
      assert.equal(reloaded.status, 200);
      assert.equal(reloaded.data.student.schedule.scheduleId, String(saved._id));
    });
    await check("new drafts stay hidden from students while staff can view their empty schedules", async () => {
      for (const endpoint of ["/api/schedules/me/current", "/api/schedules/me/registered-courses", "/api/schedules/me/current/pdf"]) {
        assert.equal((await request(endpoint, noPreferences.user)).status, 403);
      }
      for (const staff of [advisorUser, coordinator, administrator]) {
        const response = await request(`/api/schedules/${noPreferences.student.studentId}/current`, staff);
        assert.equal(response.status, 200);
        assert.equal(response.data.status, "DRAFT");
        assert.deepEqual(response.data.courses, []);
      }
      const response = await request("/api/schedules/me/current", normal.user);
      assert.equal(response.status, 200);
      assert.equal(response.data.status, "PROCESSED");
      assert.equal(response.data.courses[0].code, course.code);
    });
    await check("existing advising filters and mandatory candidates reflect the persisted draft", async () => {
      await AcademicRecord.create({
        student: noPreferences.student._id,
        academicTerm: term._id,
        course: course._id,
        status: "FAILED",
        grade: "F",
        creditHours: 2
      });
      const details = await request(`/api/advising-students/${noPreferences.student.studentId}`, advisorUser);
      assert.equal(details.status, 200);
      assert.equal(details.data.mandatoryCourses.candidates[0].courseId, String(course._id));
      const listing = await request(`/api/advising-students?scheduleStatus=DRAFT&search=${noPreferences.student.studentId}`, advisorUser);
      assert.equal(listing.status, 200);
      assert.equal(listing.data.count, 1);
      assert.equal(listing.data.students[0].workflow.status, "DRAFT");
    });
    await check("normal schedules, templates, existing students and offering capacities remain unchanged", async () => {
      const snapshots = JSON.parse(protectedDocuments);
      const originalStudents = await Student.find({
        _id: { $in: snapshots[0].map(student => student._id) }
      }).sort({ _id: 1 }).lean();
      assert.deepEqual(JSON.parse(JSON.stringify(originalStudents)), snapshots[0]);
      assert.deepEqual(JSON.parse(JSON.stringify(await CourseOffering.findById(offering._id).lean())), snapshots[1]);
      assert.deepEqual(JSON.parse(JSON.stringify(await Schedule.findById(normalSchedule._id).lean())), snapshots[2]);
      assert.deepEqual(JSON.parse(JSON.stringify(await StandardScheduleTemplate.findById(template._id).lean())), snapshots[3]);
    });
    if (process.argv.includes("--ui")) {
      const {
        runAdvisingDraftUi
      } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteAdvisingDraft.mjs")));
      await runAdvisingDraftUi({
        baseUrl,
        term,
        advisorUser,
        coordinator,
        administrator,
        studentFixture,
        token,
        check,
        create,
        savePreferences: (student, input) => SchedulingPreference.create({
          student: student._id,
          academicTerm: term._id,
          ...input
        })
      });
    }
  } catch (error) {
    failure = error;
  } finally {
    const cleanupErrors = [];
    try { await closeServer(server); } catch (error) { cleanupErrors.push(error); }
    try {
      if (ownsDatabase) {
        assert.equal(mongoose.connection.readyState, 1, "Owned test database disconnected before cleanup could be verified.");
        assertOwnedDatabase();
        try { await mongoose.connection.db.dropDatabase({ maxTimeMS: 20000 }); }
        catch (error) {
          // Atlas may allow owned collection cleanup but deny dropDatabase.
          // Network errors and unrelated Atlas errors must still fail the run.
          const denied = error.code === 13 || (error.code === 8000 &&
            /not authorized|unauthorized|authorization|not allowed|not permitted/i.test(error.message));
          if (!denied) throw error;
          console.log("dropDatabase is not authorized; clearing and dropping only this invocation's owned collections.");
          const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true, maxTimeMS: 10000 }).toArray();
          const knownCollections = new Set(Object.values(mongoose.models).map(model => model.collection.name));
          for (const { name } of collections) {
            assertOwnedDatabase();
            assert.ok(knownCollections.has(name), `Refusing to remove an unexpected collection: ${name}`);
            const collection = mongoose.connection.db.collection(name);
            await collection.deleteMany({}, { maxTimeMS: 10000 });
            assert.equal(await collection.countDocuments({}, { limit: 1, maxTimeMS: 10000 }), 0);
            try { await collection.drop({ maxTimeMS: 10000 }); }
            catch (dropError) { if (dropError.code !== 26) throw dropError; }
          }
        }
        assertOwnedDatabase();
        assert.deepEqual(await mongoose.connection.db.listCollections({}, { nameOnly: true, maxTimeMS: 10000 }).toArray(), []);
        console.log(`Removed isolated test database collections and verified none remain: ${databaseName}`);
      }
    } catch (error) { cleanupErrors.push(error); }
    finally {
      try { await bounded(mongoose.disconnect(), "MongoDB disconnect", 30000); }
      catch (error) { cleanupErrors.push(error); }
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
    if (cleanupErrors.length) {
      failure = new AggregateError(failure ? [failure, ...cleanupErrors] : cleanupErrors,
        "Requirement 62 failed or its isolated database cleanup could not be verified.");
    }
  }
  if (failure) throw failure;
}
(async () => {
  await offlineChecks();
  console.log(`Adversarial validation corpus: ${invalidTermValues().length} invalid academic-term values and ${serverOwnedFields.length} server-owned field probes, each also exercised through the API.`);
  await offlineApiChecks();
  if (process.argv.includes("--integration") || process.argv.includes("--ui")) {
    await integrationChecks();
  } else {
    console.log("MongoDB tests not executed. Add --integration; browser checks also support --ui-offline.");
  }
  console.log(`${passed} requirement-62 checks passed.`);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
