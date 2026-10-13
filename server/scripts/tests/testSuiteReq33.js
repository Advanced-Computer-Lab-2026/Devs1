require("dotenv").config();
const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const mongoose = require("mongoose");
const http = require("http");
const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");

const authRoutes = require("../../src/routes/authRoutes");
const catalogueRoutes = require("../../src/routes/catalogueRoutes");
const courseOfferingRoutes = require("../../src/routes/courseOfferingRoutes");
const academicTermRoutes = require("../../src/routes/academicTermRoutes");
const courseRoutes = require("../../src/routes/courseRoutes");
const advisingStudentRoutes = require("../../src/routes/advisingStudentRoutes");
const coordinatorRoutes = require("../../src/routes/coordinatorRoutes");
const scheduleRoutes = require("../../src/routes/scheduleRoutes");
const standardScheduleRoutes = require("../../src/routes/standardScheduleRoutes");

const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");

// Create test express app
const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use("/api/auth", authRoutes);
app.use("/api/catalogue", catalogueRoutes);
app.use("/api/course-offerings", courseOfferingRoutes);
app.use("/api/academic-terms", academicTermRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/advising-students", advisingStudentRoutes);
app.use("/api/coordinator", coordinatorRoutes);
app.use("/api/schedules", scheduleRoutes);
app.use("/api/standard-schedules", standardScheduleRoutes);

let server;
let baseUrl;
const TEST_PORT = 5056;

const results = [];

function recordTest(testName, passed, details = "") {
  results.push({ testName, passed, details });
  const statusStr = passed ? "✅ PASS" : "❌ FAIL";
  console.log(`${statusStr}: ${testName} ${details ? `(${details})` : ""}`);
}

async function request(path, options = {}) {
  const url = `${baseUrl}${path}`;
  const headers = { "Content-Type": "application/json", ...options.headers };
  const config = {
    method: options.method || "GET",
    headers,
  };
  if (options.body) {
    config.body = JSON.stringify(options.body);
  }
  const res = await fetch(url, config);
  let data;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }
  return { status: res.status, data };
}

// Helper to generate token for a user
function makeToken(user) {
  return jwt.sign(
    { id: user._id.toString(), role: user.role, email: user.email },
    process.env.JWT_SECRET || "academic-advising-secret-key-development",
    { expiresIn: "1h" }
  );
}

async function runTestSuite() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected to MongoDB for testing.");

    server = app.listen(TEST_PORT);
    baseUrl = `http://localhost:${TEST_PORT}`;
    console.log(`Test server running at ${baseUrl}\n========================================`);

    // Fetch fixture users
    const normalStudentUser = await User.findOne({ email: "nour.normal@student.guc.edu.eg" });
    const normalStudent = await Student.findOne({ user: normalStudentUser._id });
    const normToken = makeToken(normalStudentUser);

    const advisingStudentUser = await User.findOne({ email: "ahmed.hassan@student.guc.edu.eg" });
    const advisingStudent = await Student.findOne({ user: advisingStudentUser._id });
    const advisingToken = makeToken(advisingStudentUser);

    const advisorUser = await User.findOne({ email: "ahmed.advisor@guc.edu.eg" });
    const advisorToken = makeToken(advisorUser);

    // Get active academic term
    const activeTerm = await AcademicTerm.findOne({ status: "ACTIVE" });
    if (!activeTerm) {
      console.error("No active academic term found. Skipping tests.");
      process.exit(1);
    }

    // Get or create courses
    let course1 = await Course.findOne({ code: "CSEN701" });
    if (!course1) {
      course1 = await Course.create({
        code: "CSEN701",
        name: "Software Engineering",
        creditHours: 4,
        courseType: "CORE",
        faculty: "MET",
        majors: ["CS"],
        recommendedSemester: 7,
        lectureHours: 28,
        tutorialHours: 0,
        labHours: 14,
      });
    }

    // Get or create course offering with groups
    let offering1 = await CourseOffering.findOne({ course: course1._id, academicTerm: activeTerm._id });
    if (!offering1) {
      offering1 = await CourseOffering.create({
        course: course1._id,
        academicTerm: activeTerm._id,
        instructors: [{ fullName: "Dr. Instructor One", email: "ins1@guc.edu.eg" }],
        publicationStatus: "PUBLISHED",
        groups: [
          { type: "LECTURE", groupNumber: 1, day: "MONDAY", startTime: "08:30", endTime: "10:00", room: "H1", maximumCapacity: 100 },
          { type: "LAB", groupNumber: 1, day: "WEDNESDAY", startTime: "08:30", endTime: "10:00", room: "Lab 1", maximumCapacity: 30 },
        ],
      });
    } else {
      offering1.groups = [
        { type: "LECTURE", groupNumber: 1, day: "MONDAY", startTime: "08:30", endTime: "10:00", room: "H1", maximumCapacity: 100 },
        { type: "LAB", groupNumber: 1, day: "WEDNESDAY", startTime: "08:30", endTime: "10:00", room: "Lab 1", maximumCapacity: 30 },
      ];
      await offering1.save();
    }

    // Create schedule for normal student
    let schedule = await Schedule.findOne({ student: normalStudent._id, academicTerm: activeTerm._id });
    if (!schedule) {
      schedule = await Schedule.create({
        student: normalStudent._id,
        academicTerm: activeTerm._id,
        scheduleType: "STANDARD",
        status: "PROCESSED",
        entries: [
          {
            course: course1._id,
            courseOffering: offering1._id,
            lectureGroupNumber: 1,
            labGroupNumber: 1,
            creditHours: 4,
            isMandatory: true,
          },
        ],
        registeredCreditHours: 4,
      });
    } else {
      schedule.status = "PROCESSED";
      schedule.entries = [
        {
          course: course1._id,
          courseOffering: offering1._id,
          lectureGroupNumber: 1,
          labGroupNumber: 1,
          creditHours: 4,
          isMandatory: true,
        },
      ];
      schedule.registeredCreditHours = 4;
      await schedule.save();
    }

    // Create schedule for advising student
    let advisingSchedule = await Schedule.findOne({ student: advisingStudent._id, academicTerm: activeTerm._id });
    if (!advisingSchedule) {
      advisingSchedule = await Schedule.create({
        student: advisingStudent._id,
        academicTerm: activeTerm._id,
        scheduleType: "ADVISING",
        status: "READY_FOR_STUDENT_REVIEW",
        entries: [
          {
            course: course1._id,
            courseOffering: offering1._id,
            lectureGroupNumber: 1,
            labGroupNumber: 1,
            creditHours: 4,
            isMandatory: true,
          },
        ],
        registeredCreditHours: 4,
      });
    } else {
      advisingSchedule.status = "READY_FOR_STUDENT_REVIEW";
      advisingSchedule.entries = [
        {
          course: course1._id,
          courseOffering: offering1._id,
          lectureGroupNumber: 1,
          labGroupNumber: 1,
          creditHours: 4,
          isMandatory: true,
        },
      ];
      advisingSchedule.registeredCreditHours = 4;
      await advisingSchedule.save();
    }

    console.log("\n--- REQUIREMENT 33: VIEW COURSE DETAILS (LECTURE, TUTORIAL, LAB) ---");

    // 33.1: Normal student views their own course details
    {
      const res = await request(`/api/schedules/me/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      recordTest(
        "Req 33: Normal student views course details for registered course",
        res.status === 200 && data?.code === course1.code && data?.lectures?.length === 1 && data?.labs?.length === 1,
        `Course: ${data?.code}, Lectures: ${data?.lectures?.length}, Labs: ${data?.labs?.length}`
      );
    }

    // 33.2: Verify all required fields are present
    {
      const res = await request(`/api/schedules/me/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const hasAllFields =
        data &&
        data.code &&
        data.name &&
        typeof data.creditHours === "number" &&
        typeof data.lectureHours === "number" &&
        typeof data.tutorialHours === "number" &&
        typeof data.labHours === "number" &&
        Array.isArray(data.lectures) &&
        Array.isArray(data.tutorials) &&
        Array.isArray(data.labs);
      recordTest(
        "Req 33: Course details object contains all required fields",
        hasAllFields,
        `Has: code, name, creditHours, lectureHours, tutorialHours, labHours, lectures, tutorials, labs`
      );
    }

    // 33.3: Verify lecture group details
    {
      const res = await request(`/api/schedules/me/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const lecture = res.data?.lectures?.[0];
      const hasLectureDetails =
        lecture &&
        lecture.groupNumber &&
        lecture.day &&
        lecture.startTime &&
        lecture.endTime &&
        lecture.room &&
        typeof lecture.maximumCapacity === "number";
      recordTest(
        "Req 33: Lecture group contains day, time, room, and capacity details",
        hasLectureDetails,
        `Lecture Group ${lecture?.groupNumber}: ${lecture?.day} ${lecture?.startTime}-${lecture?.endTime}, ${lecture?.room}`
      );
    }

    // 33.4: Verify lab group details
    {
      const res = await request(`/api/schedules/me/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const lab = res.data?.labs?.[0];
      const hasLabDetails =
        lab &&
        lab.groupNumber &&
        lab.day &&
        lab.startTime &&
        lab.endTime &&
        lab.room &&
        typeof lab.maximumCapacity === "number";
      recordTest(
        "Req 33: Lab group contains day, time, room, and capacity details",
        hasLabDetails,
        `Lab Group ${lab?.groupNumber}: ${lab?.day} ${lab?.startTime}-${lab?.endTime}, ${lab?.room}`
      );
    }

    // 33.5: Student cannot view course they're not registered for
    {
      // Create another course the student is not registered for
      let course2 = await Course.findOne({ code: "CSEN702" });
      if (!course2) {
        course2 = await Course.create({
          code: "CSEN702",
          name: "Computer Architecture",
          creditHours: 4,
          courseType: "CORE",
          faculty: "MET",
          majors: ["CS"],
          recommendedSemester: 7,
          lectureHours: 28,
          tutorialHours: 0,
          labHours: 14,
        });
      }

      const res = await request(`/api/schedules/me/courses/${course2._id}`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      recordTest(
        "Req 33: Student cannot view details for unregistered course (404)",
        res.status === 404,
        `Status: ${res.status}, Message: ${res.data?.message}`
      );
    }

    // 33.6: Advisor can view advising student's course details
    {
      const res = await request(`/api/schedules/${advisingStudent.studentId}/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${advisorToken}` },
      });
      recordTest(
        "Req 33: Advisor can view advising student's course details",
        res.status === 200 && res.data?.code === course1.code,
        `Course: ${res.data?.code}`
      );
    }

    // 33.7: IDOR prevention: Student using /:studentId endpoint returns 403
    {
      const res = await request(`/api/schedules/${advisingStudent.studentId}/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      recordTest(
        "Req 33 IDOR Prevention: Student cannot access other student by ID endpoint (403)",
        res.status === 403,
        `Status: ${res.status}`
      );
    }

    // 33.8: Advising student can view their own course details
    {
      const res = await request(`/api/schedules/me/courses/${course1._id}`, {
        headers: { Authorization: `Bearer ${advisingToken}` },
      });
      recordTest(
        "Req 33: Advising student can view their own course details",
        res.status === 200 && res.data?.code === course1.code,
        `Course: ${res.data?.code}`
      );
    }

    console.log("\n========================================");
    const passed = results.filter((r) => r.passed).length;
    const total = results.length;
    console.log(`\nTest Summary: ${passed}/${total} tests passed`);

    if (passed === total) {
      console.log("✅ All tests passed!");
    } else {
      console.log(`❌ ${total - passed} test(s) failed.`);
    }
  } catch (error) {
    console.error("Test suite error:", error);
  } finally {
    if (server) server.close();
    await mongoose.disconnect();
    process.exit(results.every((r) => r.passed) ? 0 : 1);
  }
}

runTestSuite();
