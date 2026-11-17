// Additive exit-exam graduation-plan fixture for Ahmed Sameh Ibrahim Lasheen.
// Run from server: node scripts/seeds/seedExitExamStudent.js [--apply]
// The default mode validates without writing. The fixture is insert-only.
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../../.env") });

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const { createHash } = require("node:crypto");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");
const AcademicRecord = require("../../src/models/AcademicRecord");
const ExitExamRequest = require("../../src/models/ExitExamRequest");
const GraduationPlan = require("../../src/models/GraduationPlan");
const { validateTranscripts } = require("../../src/services/transcriptValidator");
const { semesterForMajor } = require("../../src/services/curriculumService");

const PREFIX = "EXIT-EXAM-GRADUATION-DEMO-V1";
const STUDENT_ID = "99-99115";
const STUDENT_EMAIL = "ahmed.sameh.lasheen@student.guc.edu.eg";
const STUDENT_USERNAME = "exit-exam-ahmed-lasheen";
const STUDENT_NAME = "Ahmed Sameh Ibrahim Lasheen";
const PASSWORD = "Test1234!";
const MAJOR = "DMET";
const EXIT_EXAM_COURSE_CODE = "DMET 904";
const ADVISOR_EMAIL = "noha.hamid@guc.edu.eg";
const FIRST_TERM = { academicYear: "2016/2017", season: "WINTER" };
const apply = process.argv.includes("--apply");

const stableId = (key) => new mongoose.Types.ObjectId(
  createHash("sha256").update(`${PREFIX}:${key}`).digest("hex").slice(0, 24)
);
const fail = (message) => { throw new Error(message); };
const toDate = (value) => new Date(`${value}T08:00:00.000Z`);
const addDays = (value, days) => new Date(value.getTime() + days * 86400000);
const termForSemester = (semester) => {
  let { academicYear, season } = FIRST_TERM;
  for (let step = 1; step < semester; step += 1) {
    if (season === "WINTER") {
      season = "SPRING";
    } else {
      const startYear = Number(academicYear.split("/")[1]);
      academicYear = `${startYear}/${startYear + 1}`;
      season = "WINTER";
    }
  }
  return { academicYear, season };
};
const termKey = ({ academicYear, season }) => `${academicYear}:${season}`;
const datesForTerm = ({ academicYear, season }) => {
  const endYear = Number(academicYear.split("/")[1]);
  const [start, end] = season === "WINTER"
    ? [`${endYear}-01-12`, `${endYear}-03-19`]
    : [`${endYear}-03-23`, `${endYear}-06-18`];
  const termStartDate = toDate(start);
  const termEndDate = toDate(end);
  return {
    termStartDate,
    termEndDate,
    teachingStartDate: termStartDate,
    teachingEndDate: termEndDate,
    registrationStartDate: addDays(termStartDate, -22),
    registrationEndDate: addDays(termStartDate, -1),
    advisingStartDate: addDays(termStartDate, -29),
    advisingDeadline: addDays(termStartDate, -4),
    wholeScheduleSwapDeadline: addDays(termStartDate, 3),
  };
};

const buildCourseSchedule = (coursesByCode) => {
  const required = [...coursesByCode.values()].filter((course) =>
    course.majors?.includes(MAJOR) && course.courseType !== "ELECTIVE"
  );
  const scheduled = new Map();
  const visiting = new Set();

  const scheduleCourse = (course) => {
    if (scheduled.has(course.code)) return scheduled.get(course.code);
    if (visiting.has(course.code)) fail(`The prerequisite graph contains a cycle at ${course.code}.`);
    visiting.add(course.code);
    const baseSemester = semesterForMajor(course, MAJOR);
    if (!Number.isInteger(baseSemester) || baseSemester < 1 || baseSemester > 10) {
      fail(`${course.code} has no valid ${MAJOR} curriculum semester.`);
    }
    const prerequisiteSemesters = (course.prerequisites || []).map((prerequisite) => {
      const prerequisiteCourse = coursesByCode.get(prerequisite.code);
      if (!prerequisiteCourse) fail(`${course.code} has a missing prerequisite ${prerequisite.code}.`);
      if (!prerequisiteCourse.majors?.includes(MAJOR)) {
        fail(`${course.code} has prerequisite ${prerequisite.code} outside the ${MAJOR} curriculum.`);
      }
      return scheduleCourse(prerequisiteCourse);
    });
    let semester = Math.max(baseSemester, ...prerequisiteSemesters.map((value) => value + 1));
    if (course.courseType !== "ELECTIVE") {
      while (semester % 2 !== baseSemester % 2) semester += 1;
    }
    if (semester > 10) fail(`${course.code} cannot fit in a 10-semester transcript after its prerequisites.`);
    scheduled.set(course.code, semester);
    visiting.delete(course.code);
    return semester;
  };

  required.forEach(scheduleCourse);
  const exitExamCourse = coursesByCode.get(EXIT_EXAM_COURSE_CODE);
  if (!exitExamCourse || !required.some((course) => course.code === EXIT_EXAM_COURSE_CODE)) {
    fail(`The ${EXIT_EXAM_COURSE_CODE} exit-exam course is not a required ${MAJOR} course.`);
  }
  if (scheduled.get(EXIT_EXAM_COURSE_CODE) > 9) {
    fail(`${EXIT_EXAM_COURSE_CODE} must be completed before the current semester for this fixture.`);
  }

  const semesters = Array.from({ length: 10 }, (_, index) => ({
    semester: index + 1,
    ...(index === 9 ? { current: true } : {}),
    courses: [],
  }));
  for (const course of required) {
    const semester = scheduled.get(course.code);
    if (semester === 10) {
      semesters[9].courses.push(course.code);
    } else if (course.code === EXIT_EXAM_COURSE_CODE) {
      semesters[semester - 1].courses.push([course.code, "F"]);
    } else {
      semesters[semester - 1].courses.push([course.code, "B"]);
    }
  }
  return { semesters, required, scheduled };
};

const validateFixture = (courses, studentIdForValidation) => {
  const coursesByCode = new Map(courses.map((course) => [course.code, {
    ...course,
    prerequisiteCodes: (course.prerequisites || []).map((prerequisite) => prerequisite.code),
  }]));
  const { semesters, required, scheduled } = buildCourseSchedule(coursesByCode);
  const transcript = {
    studentId: STUDENT_ID,
    firstTerm: FIRST_TERM,
    advisingReasons: ["TRANSFER_STUDENT"],
    semesters,
  };
  const student = {
    _id: studentIdForValidation,
    studentId: STUDENT_ID,
    studentType: "ADVISING",
    major: MAJOR,
    currentSemester: 10,
  };
  const { errors, warnings, plans } = validateTranscripts([transcript], {
    studentsById: new Map([[STUDENT_ID, student]]),
    coursesByCode,
  });
  if (errors.length) fail(`Transcript validation failed:\n- ${errors.join("\n- ")}`);
  if (warnings.length) fail(`Transcript validation warnings:\n- ${warnings.join("\n- ")}`);
  const plan = plans[0];
  const passed = new Set(plan.records.filter((record) => record.status === "COMPLETED").map((record) => String(record.course)));
  const current = new Set(plan.records.filter((record) => record.status === "CURRENT").map((record) => String(record.course)));
  const remaining = required.filter((course) =>
    !passed.has(String(course._id)) && !current.has(String(course._id))
  );
  if (remaining.length !== 1 || remaining[0].code !== EXIT_EXAM_COURSE_CODE) {
    fail(`Expected only ${EXIT_EXAM_COURSE_CODE} to remain; found ${remaining.map((course) => course.code).join(", ") || "none"}.`);
  }
  return { ...plan, transcriptSemesters: semesters, remainingCourse: remaining[0], scheduled };
};

const assertNoIdentityCollision = async (userId, studentObjectId) => {
  const [byId, byEmail, byUsername, byStudentId] = await Promise.all([
    User.findById(userId).lean(),
    User.findOne({ email: STUDENT_EMAIL }).lean(),
    User.findOne({ username: STUDENT_USERNAME }).lean(),
    Student.findOne({ studentId: STUDENT_ID }).lean(),
  ]);
  if (byId && (byId.email !== STUDENT_EMAIL || byId.username !== STUDENT_USERNAME || byId.role !== "STUDENT")) {
    fail(`The deterministic fixture account ID is already used by another account.`);
  }
  if (byId && byEmail && String(byId._id) !== String(byEmail._id)) fail(`${STUDENT_EMAIL} belongs to a different account.`);
  if (byId && byUsername && String(byId._id) !== String(byUsername._id)) fail(`${STUDENT_USERNAME} belongs to a different account.`);
  if (byStudentId && String(byStudentId._id) !== String(studentObjectId)) fail(`Student ID ${STUDENT_ID} already belongs to another profile.`);
  if (byStudentId && String(byStudentId.user) !== String(userId)) fail(`Student ID ${STUDENT_ID} belongs to another user.`);
  if (byEmail && String(byEmail._id) !== String(userId)) fail(`${STUDENT_EMAIL} belongs to a different account.`);
  if (byUsername && String(byUsername._id) !== String(userId)) fail(`${STUDENT_USERNAME} belongs to a different account.`);
};

const seedExitExamStudent = async () => {
  if (!process.env.MONGODB_URI) fail("MONGODB_URI is missing from server/.env.");
  const dbName = new URL(process.env.MONGODB_URI).pathname.replace(/^\//, "");
  if (dbName !== "devs1") fail(`This fixture only runs against the devs1 database (found ${dbName || "no database name"}).`);

  await mongoose.connect(process.env.MONGODB_URI);
  const now = new Date();
  const userId = stableId("user");
  const studentObjectId = stableId("student");
  const requestId = stableId("exit-exam-request");
  const graduationPlanId = stableId("graduation-plan");

  const [courses, advisorUser, coordinator, futureTerms] = await Promise.all([
    Course.find({ majors: MAJOR }).populate("prerequisites", "code majors").lean(),
    User.findOne({ email: ADVISOR_EMAIL, role: "ADVISOR", accountStatus: "ACTIVE" }).lean(),
    User.findOne({ role: "COORDINATOR", accountStatus: "ACTIVE" }).sort({ createdAt: 1, _id: 1 }).lean(),
    AcademicTerm.find({ termStartDate: { $gt: now } }).sort({ termStartDate: 1, _id: 1 }).limit(3).lean(),
  ]);
  if (!advisorUser) fail(`An active Advisor account (${ADVISOR_EMAIL}) is required. Run seedDatabase.js first.`);
  const advisor = await Advisor.findOne({ user: advisorUser._id, advisingSystemStatus: "ACTIVE" }).lean();
  if (!advisor) fail(`${ADVISOR_EMAIL} must be an active member of the advising system.`);
  if (!coordinator) fail("An active Coordinator account is required to represent the approved request decision.");
  if (!futureTerms.length) fail("No future academic terms exist. Run seedAcademicTerms.js first.");

  const validated = validateFixture(courses, studentObjectId);
  await assertNoIdentityCollision(userId, studentObjectId);
  const currentAssignment = await AdvisorAssignment.findOne({ student: studentObjectId, status: "ACTIVE" }).lean();
  if (currentAssignment && String(currentAssignment.advisor) !== String(advisor._id)) {
    fail(`The fixture already has a different active Advisor assignment (${STUDENT_ID}).`);
  }

  const termsByKey = new Map();
  for (let semester = 1; semester <= 10; semester += 1) {
    const term = termForSemester(semester);
    termsByKey.set(termKey(term), { ...term, ...datesForTerm(term) });
  }
  const planTerm = futureTerms[0];
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const studentData = {
    user: userId,
    studentId: STUDENT_ID,
    studentType: "ADVISING",
    faculty: "MET",
    major: MAJOR,
    gpa: validated.gpa,
    currentSemester: 10,
    academicStanding: validated.academicStanding,
    enrollmentStatus: "ACTIVE",
    walletBalance: 0,
    studyGroup: "EXIT-EXAM-DMET-10",
    advisingReasons: validated.advisingReasons,
  };
  const requestData = {
    _id: requestId,
    student: studentObjectId,
    advisor: advisor._id,
    failedCourse: validated.remainingCourse._id,
    reason: "Seeded test fixture: one failed course eligible for an approved exit exam in a graduation plan.",
    status: "APPROVED",
    responseNote: "Seeded Coordinator decision for exit-exam feature testing.",
    submittedAt: new Date("2026-09-01T09:00:00.000Z"),
    decidedAt: new Date("2026-09-03T09:00:00.000Z"),
    decidedBy: coordinator._id,
  };
  const planData = {
    _id: graduationPlanId,
    student: studentObjectId,
    createdByAdvisor: advisor._id,
    status: "DRAFT",
    terms: [{
      academicTerm: planTerm._id,
      totalCreditHours: 0,
      courses: [{
        course: validated.remainingCourse._id,
        academicTerm: planTerm._id,
        creditHours: 0,
        viaExitExam: true,
        exitExamRequest: requestId,
      }],
    }],
  };

  console.log(`Validated fixture: ${STUDENT_NAME} (${STUDENT_ID}), ${MAJOR}, semester 10.`);
  console.log(`Transcript records: ${validated.records.length}; only remaining course: ${validated.remainingCourse.code} (failed).`);
  console.log(`Advisor: ${ADVISOR_EMAIL}; exit-exam request: APPROVED; graduation plan: DRAFT.`);
  if (!apply) {
    console.log("Dry run only. Re-run with --apply to insert the fixture into devs1.");
    return;
  }

  await User.updateOne(
    { _id: userId },
    { $setOnInsert: {
      _id: userId,
      username: STUDENT_USERNAME,
      fullName: STUDENT_NAME,
      email: STUDENT_EMAIL,
      passwordHash,
      role: "STUDENT",
      accountStatus: "ACTIVE",
    } },
    { upsert: true, runValidators: true }
  );
  await Student.updateOne({ _id: studentObjectId }, { $setOnInsert: { _id: studentObjectId, ...studentData } }, { upsert: true, runValidators: true });
  await AdvisorAssignment.updateOne(
    { _id: stableId("advisor-assignment") },
    { $setOnInsert: {
      _id: stableId("advisor-assignment"),
      student: studentObjectId,
      advisor: advisor._id,
      status: "ACTIVE",
      assignedAt: now,
      assignedBy: coordinator._id,
    } },
    { upsert: true, runValidators: true }
  );

  const academicTermIds = new Map();
  for (const term of termsByKey.values()) {
    const savedTerm = await AcademicTerm.findOneAndUpdate(
      { academicYear: term.academicYear, season: term.season },
      { $setOnInsert: term },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    academicTermIds.set(termKey(term), savedTerm._id);
  }
  for (const [index, record] of validated.records.entries()) {
    const semester = validated.transcriptSemesters.findIndex((item) =>
      item.courses.some((entry) => (Array.isArray(entry) ? entry[0] : entry) === record.courseCode)
    ) + 1;
    const term = termForSemester(semester);
    await AcademicRecord.updateOne(
      { _id: stableId(`academic-record:${record.courseCode}:${record.attemptType}:${index}`) },
      { $setOnInsert: {
        _id: stableId(`academic-record:${record.courseCode}:${record.attemptType}:${index}`),
        student: studentObjectId,
        course: record.course,
        academicTerm: academicTermIds.get(termKey(term)),
        status: record.status,
        ...(record.grade ? { grade: record.grade } : {}),
        creditHours: record.creditHours,
        attemptType: record.attemptType,
      } },
      { upsert: true, runValidators: true }
    );
  }
  await ExitExamRequest.updateOne({ _id: requestId }, { $setOnInsert: requestData }, { upsert: true, runValidators: true });
  await GraduationPlan.updateOne({ _id: graduationPlanId }, { $setOnInsert: planData }, { upsert: true, runValidators: true });

  console.log("Exit-exam student fixture inserted. Existing records were left unchanged.");
  console.log(`Sign in with ${STUDENT_EMAIL} / ${PASSWORD}; open the graduation-plan builder as ${ADVISOR_EMAIL}.`);
};

seedExitExamStudent()
  .catch((error) => {
    console.error("Exit-exam student seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
