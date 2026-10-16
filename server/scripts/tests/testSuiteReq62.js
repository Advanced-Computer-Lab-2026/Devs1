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
  let failSave = false;
  let failDetails = false;
  try {
    await term.validate();
    for (const model of Object.values(mongoose.models)) {
      patch(model, "find", () => query([]));
      patch(model, "findOne", () => query(null));
      patch(model, "findById", () => query(null));
      patch(model, "countDocuments", async () => 0);
    }
    patch(User, "findById", userId => query(users.find(user => String(user._id) === String(userId)) || null));
    patch(Student, "findOne", filter => query(populatedStudent(students.find(student => matches(student, filter)))));
    patch(Student, "find", filter => query(students.filter(student => matches(student, filter)).map(populatedStudent)));
    patch(Advisor, "findOne", filter => query(advisors.find(advisor => matches(advisor, filter)) || null));
    patch(Advisor, "exists", async filter => advisors.find(advisor => matches(advisor, filter)) || null);
    patch(AcademicTerm, "findOne", () => query(termConfigured ? term : null));
    patch(AcademicTerm, "findById", termId => query(termConfigured && String(term._id) === String(termId) ? term : null));
    patch(Schedule, "find", filter => query(schedules.filter(schedule => matches(schedule, filter))));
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
      return this;
    });
    process.env.JWT_SECRET = randomUUID();
    const app = express();
    app.use(require("cors")());
    app.use(express.json());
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
      const response = await fetch(`${baseUrl}/api/advising-students/${student.studentId}/draft-schedule`, {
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
      for (const status of ["NOT_STARTED", "DRAFT", "READY_FOR_STUDENT_REVIEW", "REOPENED", "PROCESSED"]) {
        schedules[0].status = status;
        const before = JSON.stringify(schedules);
        assert.equal((await request(fixture.student, advisorUser)).status, 409);
        assert.equal(JSON.stringify(schedules), before);
      }
      schedules[0].status = "DRAFT";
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
    await check("controlled-model API preserves draft visibility and existing directory filters", async () => {
      const get = async (endpoint, user) => {
        const response = await fetch(`${baseUrl}${endpoint}`, {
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
    if (server) await new Promise(resolve => server.close(resolve));
    for (const restore of originals.reverse()) restore();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;else process.env.JWT_SECRET = originalSecret;
  }
}
async function integrationChecks() {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, "Set TEST_MONGODB_URI or MONGODB_URI for integration tests.");
  const databaseName = `devs1_req62_test_${randomUUID().replaceAll("-", "")}`;
  let server;
  try {
    await mongoose.connect(uri, {
      dbName: databaseName,
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000
    });
    assert.equal(mongoose.connection.name, databaseName);
    console.log(`Isolated test database: ${databaseName}`);
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    process.env.JWT_SECRET = randomUUID();
    const app = express();
    app.use(require("cors")());
    app.use(express.json());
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
      const response = await fetch(`${baseUrl}${url}`, {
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
    const body = {
      academicTerm: String(term._id)
    };
    const create = (student, staff = advisorUser, input = body) => request(`/api/advising-students/${student.studentId}/draft-schedule`, staff, input);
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
    await check("repeated creation never overwrites existing drafts, review-ready or processed schedules", async () => {
      for (const status of ["NOT_STARTED", "DRAFT", "READY_FOR_STUDENT_REVIEW", "REOPENED", "PROCESSED"]) {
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
    await check("parallel Advisor/Coordinator submissions create exactly one draft", async () => {
      const fixture = await studentFixture();
      const responses = await Promise.all([create(fixture.student, advisorUser), create(fixture.student, coordinator)]);
      assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
      assert.equal(await Schedule.countDocuments({
        student: fixture.student._id,
        academicTerm: term._id
      }), 1);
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
      const originalStudents = await Student.find({
        _id: normal.student._id
      }).lean();
      const snapshots = JSON.parse(protectedDocuments);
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
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    // Only the database created by this invocation may be removed.
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName && /^devs1_req62_test_[a-f0-9]{32}$/.test(databaseName)) {
      await mongoose.connection.dropDatabase();
      console.log(`Removed isolated test database: ${databaseName}`);
    }
    await mongoose.disconnect();
  }
}
(async () => {
  await offlineChecks();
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
