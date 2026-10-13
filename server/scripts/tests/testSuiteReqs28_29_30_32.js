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
const TEST_PORT = 5055;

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

    // 1. Fetch fixture users
    const coordinatorUser = await User.findOne({ email: "coordinator@guc.edu.eg" });
    const normalStudentUser = await User.findOne({ email: "nour.normal@student.guc.edu.eg" });
    const normalStudent2User = await User.findOne({ email: "salma.normal@student.guc.edu.eg" });
    const advisingStudentUser = await User.findOne({ email: "ahmed.hassan@student.guc.edu.eg" });
    const advisorUser = await User.findOne({ email: "ahmed.advisor@guc.edu.eg" });

    const normalStudent = await Student.findOne({ user: normalStudentUser._id });
    const normalStudent2 = await Student.findOne({ user: normalStudent2User._id });
    const advisingStudent = await Student.findOne({ user: advisingStudentUser._id });

    const coordToken = makeToken(coordinatorUser);
    const normToken = makeToken(normalStudentUser);
    const advToken = makeToken(advisorUser);
    const advisingStudToken = makeToken(advisingStudentUser);

    // 2. Term & Course offerings
    const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
    let activeTerm = await getCurrentActiveAcademicTerm();
    if (!activeTerm) {
      activeTerm = await AcademicTerm.create({
        academicYear: "2026/2027",
        season: "WINTER",
        termStartDate: new Date("2026-10-01"),
        termEndDate: new Date("2027-02-01"),
        teachingStartDate: new Date("2026-10-01"),
        teachingEndDate: new Date("2027-01-15"),
        registrationStartDate: new Date("2026-09-15"),
        registrationEndDate: new Date("2026-10-15"),
        advisingDeadline: new Date("2026-10-20"),
        wholeScheduleSwapDeadline: new Date("2026-10-25"),
      });
    }
    console.log("Using active term:", activeTerm.academicYear, activeTerm.season, activeTerm._id);

    // Ensure we have 2 test courses and offerings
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
        tutorialHours: 14,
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
        labHours: 14,
      });
    }

    let offering1 = await CourseOffering.findOne({ course: course1._id, academicTerm: activeTerm._id });
    if (!offering1) {
      offering1 = await CourseOffering.create({
        course: course1._id,
        academicTerm: activeTerm._id,
        instructors: [{ fullName: "Dr. Instructor One", email: "ins1@guc.edu.eg" }],
        publicationStatus: "PUBLISHED",
        groups: [
          { type: "LECTURE", groupNumber: 1, day: "MONDAY", startTime: "08:30", endTime: "10:00", room: "H1", maximumCapacity: 100 },
          { type: "TUTORIAL", groupNumber: 1, day: "MONDAY", startTime: "10:15", endTime: "11:45", room: "C6.101", maximumCapacity: 30 },
          { type: "LAB", groupNumber: 1, day: "WEDNESDAY", startTime: "08:30", endTime: "10:00", room: "Lab 1", maximumCapacity: 30 },
        ],
      });
    }

    let offering2 = await CourseOffering.findOne({ course: course2._id, academicTerm: activeTerm._id });
    if (!offering2) {
      offering2 = await CourseOffering.create({
        course: course2._id,
        academicTerm: activeTerm._id,
        instructors: [{ fullName: "Dr. Instructor Two", email: "ins2@guc.edu.eg" }],
        publicationStatus: "PUBLISHED",
        groups: [
          { type: "LECTURE", groupNumber: 1, day: "TUESDAY", startTime: "08:30", endTime: "10:00", room: "H2", maximumCapacity: 100 },
          { type: "TUTORIAL", groupNumber: 1, day: "TUESDAY", startTime: "10:15", endTime: "11:45", room: "C6.102", maximumCapacity: 30 },
          { type: "LAB", groupNumber: 1, day: "THURSDAY", startTime: "08:30", endTime: "10:00", room: "Lab 2", maximumCapacity: 30 },
        ],
      });
    }

    // Clean up any existing templates and schedules for clean test run
    await StandardScheduleTemplate.deleteMany({ academicTerm: activeTerm._id, major: "CS", semester: 7 });
    await Schedule.deleteMany({ academicTerm: activeTerm._id, student: { $in: [normalStudent._id, normalStudent2._id] } });

    console.log("\n--- REQUIREMENT 28: CREATE STANDARD SCHEDULE TEMPLATES ---");

    // 28.1: Unauthenticated request rejected with 401
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        body: { academicTerm: activeTerm._id.toString() },
      });
      recordTest("Req 28: Unauthenticated creation rejected", res.status === 401, `Status: ${res.status}`);
    }

    // 28.2: STUDENT role rejected with 403
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${normToken}` },
        body: { academicTerm: activeTerm._id.toString() },
      });
      recordTest("Req 28: Student role creation rejected", res.status === 403, `Status: ${res.status}`);
    }

    // 28.3: ADVISOR role rejected with 403
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${advToken}` },
        body: { academicTerm: activeTerm._id.toString() },
      });
      recordTest("Req 28: Advisor role creation rejected", res.status === 403, `Status: ${res.status}`);
    }

    // 28.4: Missing required fields rejected with 400
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: { major: "CS" },
      });
      recordTest("Req 28: Missing academic term rejected", res.status === 400, res.data?.message);
    }

    // 28.5: Invalid course group number rejected with 400
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "100",
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 999, // Does not exist
            },
          ],
        },
      });
      recordTest("Req 28: Non-existent lecture group number rejected", res.status === 400, res.data?.message);
    }

    // 28.6: Duplicate courses rejected with 400
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "100",
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
            },
            {
              course: course1._id.toString(), // Duplicate!
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
            },
          ],
        },
      });
      recordTest("Req 28: Duplicate course in template rejected", res.status === 400, res.data?.message);
    }

    // 28.7: Timetable clash detection rejected with 400
    // Create an artificial offering that clashes on MONDAY 08:30-10:00
    let clashCourse = await Course.findOne({ code: "CSEN799" });
    if (!clashCourse) {
      clashCourse = await Course.create({
        code: "CSEN799",
        name: "Clashing Subject",
        creditHours: 3,
        courseType: "CORE",
        faculty: "MET",
        majors: ["CS"],
        recommendedSemester: 7,
      });
    }
    let clashOffering = await CourseOffering.findOne({ course: clashCourse._id, academicTerm: activeTerm._id });
    if (!clashOffering) {
      clashOffering = await CourseOffering.create({
        course: clashCourse._id,
        academicTerm: activeTerm._id,
        instructors: [{ fullName: "Dr. Clash", email: "clash@guc.edu.eg" }],
        publicationStatus: "PUBLISHED",
        groups: [
          { type: "LECTURE", groupNumber: 1, day: "MONDAY", startTime: "08:30", endTime: "10:00", room: "H9", maximumCapacity: 50 },
        ],
      });
    }

    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "100",
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1, // MONDAY 08:30 - 10:00
            },
            {
              course: clashCourse._id.toString(),
              courseOffering: clashOffering._id.toString(),
              lectureGroupNumber: 1, // MONDAY 08:30 - 10:00 (Clash!)
            },
          ],
        },
      });
      recordTest("Req 28: Timetable slot clash detected and rejected", res.status === 400, res.data?.message);
    }

    // 28.8: Valid template creation succeeds (DRAFT)
    let createdDraftTemplate;
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "100",
          name: "CS Sem 7 Group 100",
          publicationStatus: "DRAFT",
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
              tutorialGroupNumber: 1,
              labGroupNumber: 1,
            },
          ],
        },
      });
      createdDraftTemplate = res.data?.template;
      recordTest(
        "Req 28: Valid standard schedule template creation (DRAFT)",
        res.status === 201 && createdDraftTemplate?.registeredCreditHours === 4,
        `Hours: ${createdDraftTemplate?.registeredCreditHours}`
      );
    }

    // 28.9: Prevent duplicate conflicting template for same term, major, semester, study group
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "100",
          publicationStatus: "DRAFT",
          courses: [],
        },
      });
      recordTest("Req 28: Conflicting duplicate template rejected with 409", res.status === 409, res.data?.message);
    }

    // 28.10: Valid template creation (PUBLISHED with 2 courses = 8 credit hours)
    let publishedTemplate;
    {
      const res = await request("/api/standard-schedules", {
        method: "POST",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "101",
          name: "CS Sem 7 Group 101 Standard",
          publicationStatus: "PUBLISHED",
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
              tutorialGroupNumber: 1,
              labGroupNumber: 1,
            },
            {
              course: course2._id.toString(),
              courseOffering: offering2._id.toString(),
              lectureGroupNumber: 1,
              tutorialGroupNumber: 1,
              labGroupNumber: 1,
            },
          ],
        },
      });
      publishedTemplate = res.data?.template;
      recordTest(
        "Req 28: Valid PUBLISHED template created with calculated credit hours",
        res.status === 201 && publishedTemplate?.registeredCreditHours === 8,
        `Credit Hours: ${publishedTemplate?.registeredCreditHours}`
      );
    }

    console.log("\n--- REQUIREMENT 29: UPDATE STANDARD SCHEDULE TEMPLATES ---");

    // 29.1: Unauthorized user cannot update
    {
      const res = await request(`/api/standard-schedules/${createdDraftTemplate._id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${normToken}` },
        body: { name: "Hacked Template" },
      });
      recordTest("Req 29: Student unauthorized to update template (403)", res.status === 403, `Status: ${res.status}`);
    }

    // 29.2: Updating draft template metadata and publishing it
    {
      const res = await request(`/api/standard-schedules/${createdDraftTemplate._id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "100",
          name: "CS Sem 7 Group 100 Updated",
          publicationStatus: "PUBLISHED",
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
              tutorialGroupNumber: 1,
              labGroupNumber: 1,
            },
          ],
        },
      });
      recordTest("Req 29: Coordinator updates draft to published", res.status === 200 && res.data?.template?.publicationStatus === "PUBLISHED");
    }

    console.log("\n--- REQUIREMENT 30: ASSIGN / REASSIGN NORMAL STUDENTS ---");

    // 30.1: Unauthorized role cannot assign student
    {
      const res = await request(`/api/coordinator/students/${normalStudent.studentId}/standard-schedule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${normToken}` },
        body: { templateId: publishedTemplate._id.toString() },
      });
      recordTest("Req 30: Student cannot self-assign template (403)", res.status === 403, `Status: ${res.status}`);
    }

    // 30.2: Advising student cannot be assigned standard schedule
    {
      const res = await request(`/api/coordinator/students/${advisingStudent.studentId}/standard-schedule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: { templateId: publishedTemplate._id.toString() },
      });
      recordTest("Req 30: Advising student assignment rejected with 403", res.status === 403, res.data?.message);
    }

    // 30.3: Mismatched major/semester rejected with 400
    // normalStudent2 is DMET Semester 5, template is CS Semester 7
    {
      const res = await request(`/api/coordinator/students/${normalStudent2.studentId}/standard-schedule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: { templateId: publishedTemplate._id.toString() },
      });
      recordTest("Req 30: Mismatched major/semester rejected with 400", res.status === 400, res.data?.message);
    }

    // 30.4: Cannot assign a DRAFT template
    let anotherDraft = await StandardScheduleTemplate.create({
      academicTerm: activeTerm._id,
      major: "CS",
      semester: 7,
      studyGroup: "102",
      groupNumber: 102,
      name: "Draft 102",
      publicationStatus: "DRAFT",
      registeredCreditHours: 4,
      courses: [
        {
          course: course1._id,
          courseOffering: offering1._id,
          lectureGroupNumber: 1,
          creditHours: 4,
        },
      ],
    });

    {
      const res = await request(`/api/coordinator/students/${normalStudent.studentId}/standard-schedule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: { templateId: anotherDraft._id.toString() },
      });
      recordTest("Req 30: Assigning DRAFT template rejected with 400", res.status === 400, res.data?.message);
    }

    // 30.5: Successful assignment of NORMAL student to published template
    let assignedResult;
    {
      const res = await request(`/api/coordinator/students/${normalStudent.studentId}/standard-schedule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: { templateId: publishedTemplate._id.toString() },
      });
      assignedResult = res.data?.result;
      recordTest(
        "Req 30: Coordinator assigns normal student to published template",
        res.status === 200 && assignedResult?.status === "PROCESSED" && assignedResult?.studyGroup === "101",
        `StudyGroup: ${assignedResult?.studyGroup}, Status: ${assignedResult?.status}`
      );
    }

    // Verify Schedule and Student document in DB
    const studentDb = await Student.findOne({ studentId: normalStudent.studentId });
    const scheduleDb = await Schedule.findOne({ student: normalStudent._id, academicTerm: activeTerm._id });
    recordTest(
      "Req 30: Student studyGroup updated and Schedule status is PROCESSED",
      studentDb.studyGroup === "101" && scheduleDb.status === "PROCESSED" && scheduleDb.scheduleType === "STANDARD" && scheduleDb.registeredCreditHours === 8,
      `Schedule type: ${scheduleDb?.scheduleType}, Entries: ${scheduleDb?.entries?.length}`
    );

    // 30.6: Reassign student to another published template (Group 100)
    {
      const res = await request(`/api/coordinator/students/${normalStudent.studentId}/standard-schedule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: { templateId: createdDraftTemplate._id.toString() },
      });
      const reassignResult = res.data?.result;
      const updatedSchedule = await Schedule.findOne({ student: normalStudent._id, academicTerm: activeTerm._id });
      recordTest(
        "Req 30: Reassignment updates active schedule and studyGroup (version incremented)",
        res.status === 200 && reassignResult?.studyGroup === "100" && updatedSchedule.version > 1 && updatedSchedule.registeredCreditHours === 4,
        `New studyGroup: ${reassignResult?.studyGroup}, Version: ${updatedSchedule?.version}`
      );
    }

    // 29.3 (Req 29 Safety): Attempting to unpublish or modify courses of a template that HAS student schedules
    // Re-assign student to publishedTemplate (Group 101) first so it has active schedule
    await request(`/api/coordinator/students/${normalStudent.studentId}/standard-schedule`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${coordToken}` },
      body: { templateId: publishedTemplate._id.toString() },
    });

    {
      // Try to unpublish publishedTemplate
      const res = await request(`/api/standard-schedules/${publishedTemplate._id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "101",
          publicationStatus: "DRAFT", // Should be blocked!
          courses: [
            {
              course: course1._id.toString(),
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
            },
          ],
        },
      });
      recordTest("Req 29 Safety: Unpublishing template with active student schedules is blocked", res.status === 400, res.data?.message);
    }

    {
      // Try to modify courses of publishedTemplate
      const res = await request(`/api/standard-schedules/${publishedTemplate._id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${coordToken}` },
        body: {
          academicTerm: activeTerm._id.toString(),
          major: "CS",
          semester: 7,
          studyGroup: "101",
          publicationStatus: "PUBLISHED",
          courses: [
            {
              course: course1._id.toString(), // Removed course2! Should be blocked!
              courseOffering: offering1._id.toString(),
              lectureGroupNumber: 1,
            },
          ],
        },
      });
      recordTest("Req 29 Safety: Mutating courses on template with active student schedules is blocked", res.status === 400, res.data?.message);
    }

    console.log("\n--- REQUIREMENT 32: VIEW REGISTERED COURSES AND CREDIT HOURS ---");

    // 32.1: Student views their own registered courses
    {
      const res = await request("/api/schedules/me/registered-courses", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      const sumCreditHours = data?.courses?.reduce((sum, c) => sum + c.creditHours, 0);
      recordTest(
        "Req 32: Normal student views own registered courses & total hours",
        res.status === 200 && data?.courses?.length === 2 && data?.totalRegisteredCreditHours === 8 && sumCreditHours === 8,
        `Total Hours: ${data?.totalRegisteredCreditHours}, Courses: ${data?.courses?.map((c) => c.code).join(", ")}`
      );
    }

    // 32.2: Verify returned fields: code, name, creditHours
    {
      const res = await request("/api/schedules/me/registered-courses", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const firstCourse = res.data?.courses?.[0];
      recordTest(
        "Req 32: Course object contains code, name, and creditHours",
        firstCourse && firstCourse.code && firstCourse.name && typeof firstCourse.creditHours === "number",
        `Sample: ${firstCourse?.code} - ${firstCourse?.name} (${firstCourse?.creditHours} hrs)`
      );
    }

    // 32.3: IDOR prevention: student cannot view another student's schedule by passing studentId
    {
      // Calling /me ignores params, but calling /:studentId with STUDENT role must be 403
      const res = await request(`/api/schedules/${advisingStudent.studentId}/registered-courses`, {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      recordTest("Req 32 IDOR Prevention: Student cannot access other student by ID endpoint (403)", res.status === 403, `Status: ${res.status}`);
    }

    // 32.4: Empty schedule handling: normal student with no schedule
    {
      const res = await request("/api/schedules/me/registered-courses", {
        headers: { Authorization: `Bearer ${makeToken(normalStudent2User)}` },
      });
      recordTest(
        "Req 32: Student with no schedule receives empty courses & 0 hours gracefully",
        res.status === 200 && res.data?.courses?.length === 0 && res.data?.totalRegisteredCreditHours === 0,
        `Message: ${res.data?.message}`
      );
    }

    // 32.5: Advising student with READY_FOR_STUDENT_REVIEW can view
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
            creditHours: 4,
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
          creditHours: 4,
        },
      ];
      advisingSchedule.registeredCreditHours = 4;
      await advisingSchedule.save();
    }

    {
      const res = await request("/api/schedules/me/registered-courses", {
        headers: { Authorization: `Bearer ${advisingStudToken}` },
      });
      recordTest(
        "Req 32: Advising student in READY_FOR_STUDENT_REVIEW views registered courses",
        res.status === 200 && res.data?.totalRegisteredCreditHours === 4,
        `Total Hours: ${res.data?.totalRegisteredCreditHours}`
      );
    }

    console.log("\n--- REQUIREMENT 31 REGRESSION: WEEKLY TIMETABLE CALENDAR ---");

    // 31.1: Verify Requirement 31 GET /api/schedules/me/current still works
    {
      const res = await request("/api/schedules/me/current", {
        headers: { Authorization: `Bearer ${normToken}` },
      });
      const data = res.data;
      recordTest(
        "Req 31 Compatibility: GET /me/current returns weeklyActivities and daysOff",
        res.status === 200 && Array.isArray(data?.weeklyActivities) && Array.isArray(data?.daysOff) && data?.weeklyActivities?.length > 0,
        `Activities count: ${data?.weeklyActivities?.length}, Days off: ${data?.daysOff?.join(", ")}`
      );
    }

    console.log("\n========================================");
    const total = results.length;
    const passed = results.filter((r) => r.passed).length;
    const failed = total - passed;
    console.log(`TEST SUMMARY: ${passed}/${total} PASSED (${failed} failed)`);
    console.log("========================================");

    if (failed > 0) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("Test execution failed with error:", error);
    process.exitCode = 1;
  } finally {
    if (server) server.close();
    await mongoose.connection.close();
  }
}

runTestSuite();
