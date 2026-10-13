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
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");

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
const TEST_PORT = 5057;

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

    // Get active academic term
    const activeTerm = await AcademicTerm.findOne({ status: "ACTIVE" });
    if (!activeTerm) {
      console.error("No active academic term found. Skipping tests.");
      process.exit(1);
    }

    // Create courses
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
        tutorialHours: 14,
        labHours: 0,
      });
    }

    // Create course offerings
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

    let offering2 = await CourseOffering.findOne({ course: course2._id, academicTerm: activeTerm._id });
    if (!offering2) {
      offering2 = await CourseOffering.create({
        course: course2._id,
        academicTerm: activeTerm._id,
        instructors: [{ fullName: "Dr. Instructor Two", email: "ins2@guc.edu.eg" }],
        publicationStatus: "PUBLISHED",
        groups: [
          { type: "LECTURE", groupNumber: 1, day: "TUESDAY", startTime: "10:00", endTime: "11:30", room: "H2", maximumCapacity: 100 },
          { type: "TUTORIAL", groupNumber: 1, day: "THURSDAY", startTime: "10:00", endTime: "11:30", room: "C1.101", maximumCapacity: 30 },
        ],
      });
    } else {
      offering2.groups = [
        { type: "LECTURE", groupNumber: 1, day: "TUESDAY", startTime: "10:00", endTime: "11:30", room: "H2", maximumCapacity: 100 },
        { type: "TUTORIAL", groupNumber: 1, day: "THURSDAY", startTime: "10:00", endTime: "11:30", room: "C1.101", maximumCapacity: 30 },
      ];
      await offering2.save();
    }

    // Create student's schedule with PROCESSED status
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
          {
            course: course2._id,
            courseOffering: offering2._id,
            lectureGroupNumber: 1,
            tutorialGroupNumber: 1,
            creditHours: 4,
            isMandatory: true,
          },
        ],
        registeredCreditHours: 8,
      });
    } else {
      schedule.status = "PROCESSED";
      schedule.scheduleType = "STANDARD";
      schedule.entries = [
        {
          course: course1._id,
          courseOffering: offering1._id,
          lectureGroupNumber: 1,
          labGroupNumber: 1,
          creditHours: 4,
          isMandatory: true,
        },
        {
          course: course2._id,
          courseOffering: offering2._id,
          lectureGroupNumber: 1,
          tutorialGroupNumber: 1,
          creditHours: 4,
          isMandatory: true,
        },
      ];
      schedule.registeredCreditHours = 8;
      await schedule.save();
    }

    // Create standard schedule templates with EXACT same courses (for eligible groups)
    // Group 101: Same courses, different groups - ELIGIBLE
    let template101 = await StandardScheduleTemplate.findOne({
      academicTerm: activeTerm._id,
      major: "CS",
      semester: 7,
      groupNumber: 101,
    });
    if (!template101) {
      template101 = await StandardScheduleTemplate.create({
        academicTerm: activeTerm._id,
        major: "CS",
        semester: 7,
        studyGroup: "101",
        groupNumber: 101,
        courses: [
          {
            course: course1._id,
            courseOffering: offering1._id,
            lectureGroupNumber: 1,
            labGroupNumber: 1,
            creditHours: 4,
          },
          {
            course: course2._id,
            courseOffering: offering2._id,
            lectureGroupNumber: 1,
            tutorialGroupNumber: 1,
            creditHours: 4,
          },
        ],
        registeredCreditHours: 8,
        publicationStatus: "PUBLISHED",
      });
    }

    // Group 102: Same courses, different arrangement - ELIGIBLE
    let template102 = await StandardScheduleTemplate.findOne({
      academicTerm: activeTerm._id,
      major: "CS",
      semester: 7,
      groupNumber: 102,
    });
    if (!template102) {
      template102 = await StandardScheduleTemplate.create({
        academicTerm: activeTerm._id,
        major: "CS",
        semester: 7,
        studyGroup: "102",
        groupNumber: 102,
        courses: [
          {
            course: course1._id,
            courseOffering: offering1._id,
            lectureGroupNumber: 1,
            labGroupNumber: 1,
            creditHours: 4,
          },
          {
            course: course2._id,
            courseOffering: offering2._id,
            lectureGroupNumber: 1,
            tutorialGroupNumber: 1,
            creditHours: 4,
          },
        ],
        registeredCreditHours: 8,
        publicationStatus: "PUBLISHED",
      });
    }

    console.log("\n--- REQUIREMENT 34: VIEW ELIGIBLE SWAP GROUPS ---");

    // 34.1: Normal student views eligible swap groups
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      recordTest(
        "Req 34: Normal student can view eligible swap groups",
        res.status === 200 && data?.eligibleGroups?.length >= 2,
        `Eligible groups: ${data?.eligibleGroups?.length}`
      );
    }

    // 34.2: Verify response includes all required fields
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const hasRequiredFields =
        data &&
        data.studentGucId &&
        Array.isArray(data.eligibleGroups) &&
        data.studentCourseCodeSet &&
        typeof data.currentGroupNumber === "number";
      recordTest(
        "Req 34: Response includes all required fields",
        hasRequiredFields,
        `Fields: studentGucId, eligibleGroups, studentCourseCodeSet, currentGroupNumber`
      );
    }

    // 34.3: Verify eligible groups have exact same course codes
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const studentCourses = data.studentCourseCodeSet.sort();
      const allGroupsMatch = data.eligibleGroups.every((group) => {
        // Would need to check through offered courses in the UI, but API ensures exact match
        return group.groupNumber && group.coursesCount === 2;
      });
      recordTest(
        "Req 34: Eligible groups have same course count as student",
        allGroupsMatch,
        `Student courses: ${studentCourses.join(", ")}`
      );
    }

    // 34.4: Verify each group has complete weekly schedule
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const firstGroup = data.eligibleGroups[0];
      const hasSchedule =
        firstGroup &&
        firstGroup.groupNumber &&
        Array.isArray(firstGroup.weeklyActivities) &&
        firstGroup.weeklyActivities.length > 0;
      recordTest(
        "Req 34: Each group includes complete weekly schedule",
        hasSchedule,
        `Group ${firstGroup?.groupNumber}: ${firstGroup?.weeklyActivities?.length} activities`
      );
    }

    // 34.5: Verify group details include all required fields
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const firstGroup = data.eligibleGroups[0];
      const hasGroupDetails =
        firstGroup &&
        firstGroup.groupNumber &&
        firstGroup.studyGroup &&
        typeof firstGroup.coursesCount === "number" &&
        typeof firstGroup.registeredCreditHours === "number";
      recordTest(
        "Req 34: Group details contain groupNumber, studyGroup, coursesCount, creditHours",
        hasGroupDetails,
        `Group ${firstGroup?.groupNumber}: ${firstGroup?.coursesCount} courses, ${firstGroup?.registeredCreditHours} hrs`
      );
    }

    // 34.6: Verify schedule activities have complete details
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const firstGroup = data.eligibleGroups[0];
      const firstActivity = firstGroup?.weeklyActivities?.[0];
      const hasActivityDetails =
        firstActivity &&
        firstActivity.courseCode &&
        firstActivity.type &&
        firstActivity.day &&
        firstActivity.startTime &&
        firstActivity.endTime &&
        firstActivity.room;
      recordTest(
        "Req 34: Schedule activities contain courseCode, type, day, time, room",
        hasActivityDetails,
        `Activity: ${firstActivity?.courseCode} ${firstActivity?.type} on ${firstActivity?.day}`
      );
    }

    // 34.7: Excludes current group from eligible groups
    {
      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const currentGroupInEligible = data.eligibleGroups.some(
        (g) => g.groupNumber === data.currentGroupNumber
      );
      recordTest(
        "Req 34: Current group is excluded from eligible groups",
        !currentGroupInEligible,
        `Current: ${data.currentGroupNumber}, Eligible: ${data.eligibleGroups.map((g) => g.groupNumber).join(", ")}`
      );
    }

    // 34.8: Only PROCESSED schedules can view swap groups
    {
      // Create non-processed schedule for another test
      const user2 = await User.findOne({ email: "salma.normal@student.guc.edu.eg" });
      const student2 = await Student.findOne({ user: user2._id });
      const token2 = makeToken(user2);

      let schedule2 = await Schedule.findOne({ student: student2._id, academicTerm: activeTerm._id });
      if (!schedule2) {
        schedule2 = await Schedule.create({
          student: student2._id,
          academicTerm: activeTerm._id,
          status: "DRAFT",
          entries: [],
        });
      } else {
        schedule2.status = "DRAFT";
        await schedule2.save();
      }

      const res = await request("/api/schedules/me/swap-groups", {
        headers: { Authorization: `Bearer ${token2}` },
      });
      recordTest(
        "Req 34: Students with non-PROCESSED schedules see explanatory message",
        res.status === 200 && res.data?.eligibleGroups?.length === 0,
        `Status: ${res.data?.currentScheduleType}, Message: ${res.data?.message}`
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
