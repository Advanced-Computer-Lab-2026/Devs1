require("dotenv").config();

const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const mountApiRoutes = require("../../src/routes");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Schedule = require("../../src/models/Schedule");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const WholeScheduleSwapRequest = require("../../src/models/WholeScheduleSwapRequest");

const app = express();
app.use(express.json());
mountApiRoutes(app);

const credentials = {
  salma: { email: "salma.normal@student.guc.edu.eg", password: "Test1234!" },
  ziad: { email: "ziad.normal@student.guc.edu.eg", password: "Test1234!" },
};

const login = async (key) => {
  const response = await request(app).post("/api/auth/login").send(credentials[key]);
  assert.equal(response.status, 200, `${key} login failed: ${JSON.stringify(response.body)}`);
  assert.ok(response.body.token, `${key} login returned no token.`);
  return response.body.token;
};

const api = (token) => ({
  get: (path) => request(app).get(path).set("Authorization", `Bearer ${token}`),
  post: (path, body) => request(app).post(path).set("Authorization", `Bearer ${token}`).send(body),
});

const loadPair = async (term) => {
  const users = await User.find({ email: { $in: Object.values(credentials).map((item) => item.email) } }).lean();
  const userByEmail = new Map(users.map((user) => [user.email, user]));
  const students = await Student.find({ user: { $in: users.map((user) => user._id) } }).lean();
  const studentByUser = new Map(students.map((student) => [String(student.user), student]));
  const pair = {};
  for (const [key, loginData] of Object.entries(credentials)) {
    const user = userByEmail.get(loginData.email);
    assert.ok(user, `${key} user was not found.`);
    const student = studentByUser.get(String(user._id));
    assert.ok(student, `${key} student profile was not found.`);
    const schedule = await Schedule.findOne({ student: student._id, academicTerm: term._id })
      .populate("standardScheduleTemplate")
      .lean();
    assert.equal(student.studentType, "NORMAL");
    assert.equal(schedule?.status, "PROCESSED");
    pair[key] = { user, student, schedule };
  }
  return pair;
};

const scheduleSignature = (schedule) => ({
  template: String(schedule.standardScheduleTemplate._id || schedule.standardScheduleTemplate),
  entries: schedule.entries.map((entry) => ({
    course: String(entry.course),
    offering: String(entry.courseOffering),
    lecture: entry.lectureGroupNumber ?? null,
    tutorial: entry.tutorialGroupNumber ?? null,
    lab: entry.labGroupNumber ?? null,
    hours: entry.creditHours,
  })),
  registeredCreditHours: schedule.registeredCreditHours,
});

const createOrFindOpen = async ({ actor, student, desiredGroup, token, term }) => {
  const existing = await WholeScheduleSwapRequest.findOne({
    requester: student._id,
    academicTerm: term._id,
    status: "OPEN",
  }).lean();
  if (existing) {
    assert.ok(existing.desiredGroupNumbers.includes(desiredGroup));
    return String(existing._id);
  }
  const response = await api(token).post("/api/schedules/me/swap-requests", {
    desiredGroupNumbers: [desiredGroup],
  });
  assert.equal(response.status, 201, `${actor} submission failed: ${JSON.stringify(response.body)}`);
  return response.body.requestId;
};

async function run() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    const term = await AcademicTerm.findOne({ academicYear: "2026/2027", season: "WINTER" }).lean();
    assert.ok(term, "WINTER 2026/2027 was not found.");
    assert.ok(new Date() <= new Date(term.wholeScheduleSwapDeadline), "The whole-schedule swap deadline has passed.");

    const [salmaToken, ziadToken] = await Promise.all([login("salma"), login("ziad")]);
    const initial = await loadPair(term);
    const salmaGroup = Number(initial.salma.schedule.standardScheduleTemplate.groupNumber);
    const ziadGroup = Number(initial.ziad.schedule.standardScheduleTemplate.groupNumber);
    assert.notEqual(salmaGroup, ziadGroup, "Salma and Ziad must start in different groups.");
    const initialSalma = scheduleSignature(initial.salma.schedule);
    const initialZiad = scheduleSignature(initial.ziad.schedule);
    assert.deepEqual(
      initialSalma.entries.map((entry) => entry.course).sort(),
      initialZiad.entries.map((entry) => entry.course).sort()
    );

    const forwardId = await createOrFindOpen({
      actor: "Salma",
      student: initial.salma.student,
      desiredGroup: ziadGroup,
      token: salmaToken,
      term,
    });
    const salmaForwardHistory = await api(salmaToken).get("/api/schedules/me/swap-requests");
    assert.equal(salmaForwardHistory.status, 200);
    const salmaForwardCard = salmaForwardHistory.body.requests.find((item) => item.requestId === forwardId);
    assert.ok(salmaForwardCard?.displaySchedules?.some((item) =>
      item.groupNumber === ziadGroup && item.description.includes("Requested destination")
    ), "Salma's open request did not display Ziad's destination group schedule.");
    const ziadOpen = await api(ziadToken).get("/api/schedules/me/swap-requests/open");
    assert.equal(ziadOpen.status, 200);
    const visibleForward = ziadOpen.body.requests.find((item) => item.requestId === forwardId);
    assert.ok(visibleForward, "Ziad did not receive Salma's eligible open request.");
    const anonymousPayload = JSON.stringify(visibleForward);
    for (const identity of [initial.salma.user.email, initial.salma.user.fullName, initial.salma.student.studentId]) {
      assert.ok(!anonymousPayload.includes(identity), `Open request leaked Salma identity: ${identity}`);
    }

    const forwardCompletion = await api(ziadToken).post(`/api/schedules/me/swap-requests/${forwardId}/complete`);
    assert.equal(forwardCompletion.status, 200, JSON.stringify(forwardCompletion.body));
    const afterForward = await loadPair(term);
    assert.deepEqual(scheduleSignature(afterForward.salma.schedule), initialZiad);
    assert.deepEqual(scheduleSignature(afterForward.ziad.schedule), initialSalma);

    const reverseId = await createOrFindOpen({
      actor: "Ziad",
      student: afterForward.ziad.student,
      desiredGroup: ziadGroup,
      token: ziadToken,
      term,
    });
    const ziadReverseHistory = await api(ziadToken).get("/api/schedules/me/swap-requests");
    assert.equal(ziadReverseHistory.status, 200);
    const ziadReverseCard = ziadReverseHistory.body.requests.find((item) => item.requestId === reverseId);
    assert.ok(ziadReverseCard?.displaySchedules?.some((item) =>
      item.groupNumber === ziadGroup && item.description.includes("Requested destination")
    ), "Ziad's open request did not display Salma's destination group schedule.");
    const salmaOpen = await api(salmaToken).get("/api/schedules/me/swap-requests/open");
    assert.equal(salmaOpen.status, 200);
    assert.ok(
      salmaOpen.body.requests.some((item) => item.requestId === reverseId),
      "Salma did not receive Ziad's eligible reverse request."
    );

    const reverseCompletion = await api(salmaToken).post(`/api/schedules/me/swap-requests/${reverseId}/complete`);
    assert.equal(reverseCompletion.status, 200, JSON.stringify(reverseCompletion.body));
    const restored = await loadPair(term);
    assert.deepEqual(scheduleSignature(restored.salma.schedule), initialSalma);
    assert.deepEqual(scheduleSignature(restored.ziad.schedule), initialZiad);
    assert.equal(restored.salma.student.studyGroup, String(salmaGroup));
    assert.equal(restored.ziad.student.studyGroup, String(ziadGroup));

    const [forward, reverse] = await Promise.all([
      WholeScheduleSwapRequest.findById(forwardId).lean(),
      WholeScheduleSwapRequest.findById(reverseId).lean(),
    ]);
    assert.equal(forward.status, "COMPLETED");
    assert.equal(reverse.status, "COMPLETED");
    assert.equal(await WholeScheduleSwapRequest.countDocuments({
      requester: { $in: [restored.salma.student._id, restored.ziad.student._id] },
      status: "OPEN",
    }), 0);

    console.log(JSON.stringify({
      result: "PASS",
      term: `${term.academicYear} ${term.season}`,
      forward: { requester: "Salma", recipient: "Ziad", requestId: forwardId, status: forward.status },
      reverse: { requester: "Ziad", recipient: "Salma", requestId: reverseId, status: reverse.status },
      finalState: {
        salma: { email: credentials.salma.email, studentId: restored.salma.student.studentId, group: restored.salma.student.studyGroup },
        ziad: { email: credentials.ziad.email, studentId: restored.ziad.student.studentId, group: restored.ziad.student.studyGroup },
        openRequests: 0,
      },
    }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
