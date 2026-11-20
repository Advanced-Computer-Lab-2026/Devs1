// Graduation-plan workflow fixtures with transcript-validated advising students.
// Run from server: node scripts/seeds/seedGraduationPlanStudents.js [--apply]
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../../.env"), quiet: true });
require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);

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
const GraduationPlan = require("../../src/models/GraduationPlan");
const { validateTranscripts } = require("../../src/services/transcriptValidator");
const { semesterForMajor } = require("../../src/services/curriculumService");

const PREFIX = "GRADUATION-PLAN-STUDENTS-DEMO-V1";
const ADVISOR_EMAIL = "noha.hamid@guc.edu.eg";
const PASSWORD = "Test1234!";
const FIRST_TERM = { academicYear: "2016/2017", season: "WINTER" };
const FIXTURES = [
  { key: "READY", studentId: "99-99201", fullName: "Graduation Ready Student", username: "grad-plan-ready-student", email: "grad.plan.ready@student.guc.edu.eg", major: "DMET", stage: "READY" },
  { key: "DRAFT", studentId: "99-99202", fullName: "Graduation Draft Student", username: "grad-plan-draft-student", email: "grad.plan.draft@student.guc.edu.eg", major: "CS", stage: "DRAFT" },
  { key: "SUBMITTED", studentId: "99-99203", fullName: "Graduation Submitted Student", username: "grad-plan-submitted-student", email: "grad.plan.submitted@student.guc.edu.eg", major: "DMET", stage: "SUBMITTED" },
  { key: "ACCEPTED", studentId: "99-99204", fullName: "Graduation Accepted Student", username: "grad-plan-accepted-student", email: "grad.plan.accepted@student.guc.edu.eg", major: "CS", stage: "ACCEPTED" },
];
const apply = process.argv.includes("--apply");
const fail = (message) => { throw new Error(message); };
const stableId = (key) => new mongoose.Types.ObjectId(
  createHash("sha256").update(`${PREFIX}:${key}`).digest("hex").slice(0, 24)
);
const toDate = (value) => new Date(`${value}T08:00:00.000Z`);
const addDays = (value, days) => new Date(value.getTime() + days * 86400000);
const termForSemester = (semester) => {
  let { academicYear, season } = FIRST_TERM;
  for (let step = 1; step < semester; step += 1) {
    if (season === "WINTER") season = "SPRING";
    else {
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
    termStartDate, termEndDate, teachingStartDate: termStartDate, teachingEndDate: termEndDate,
    registrationStartDate: addDays(termStartDate, -22), registrationEndDate: addDays(termStartDate, -1),
    advisingStartDate: addDays(termStartDate, -29), advisingDeadline: addDays(termStartDate, -4),
    wholeScheduleSwapDeadline: addDays(termStartDate, 3),
  };
};

const buildCourseSchedule = (coursesByCode, major) => {
  const required = [...coursesByCode.values()].filter((course) =>
    course.majors?.includes(major) && course.courseType !== "ELECTIVE");
  const scheduled = new Map();
  const visiting = new Set();
  const scheduleCourse = (course) => {
    if (scheduled.has(course.code)) return scheduled.get(course.code);
    if (visiting.has(course.code)) fail(`Prerequisite cycle at ${course.code}.`);
    visiting.add(course.code);
    const base = semesterForMajor(course, major);
    if (!Number.isInteger(base) || base < 1 || base > 10) fail(`${course.code} has no valid ${major} curriculum semester.`);
    const prerequisites = (course.prerequisites || []).map((prerequisite) => {
      const parent = coursesByCode.get(prerequisite.code);
      if (!parent || !parent.majors?.includes(major)) fail(`${course.code} has an invalid ${major} prerequisite ${prerequisite.code}.`);
      return scheduleCourse(parent);
    });
    let semester = Math.max(base, ...prerequisites.map((value) => value + 1));
    if (course.courseType !== "ELECTIVE") while (semester % 2 !== base % 2) semester += 1;
    if (semester > 10) fail(`${course.code} cannot fit in a 10-semester ${major} curriculum.`);
    scheduled.set(course.code, semester);
    visiting.delete(course.code);
    return semester;
  };
  required.forEach(scheduleCourse);
  const semesters = Array.from({ length: 10 }, (_, index) => ({
    semester: index + 1,
    ...(index === 9 ? { current: true } : {}),
    courses: [],
  }));
  for (const course of required) {
    const semester = scheduled.get(course.code);
    if (semester < 10) semesters[semester - 1].courses.push([course.code, "B"]);
  }
  return { required, scheduled, semesters };
};

const buildValidPlanTerms = (courses, futureTerms) => {
  const terms = futureTerms.map((term) => ({
    academicTerm: term._id,
    season: term.season,
    academicYear: term.academicYear,
    termEndDate: term.termEndDate,
    totalCreditHours: 0,
    courses: [],
  }));
  const sortedCourses = [...courses].sort((a, b) =>
    (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99) || a.code.localeCompare(b.code));
  for (const course of sortedCourses) {
    const term = terms.find((candidate) =>
      (!course.offeringSeasons?.length || course.offeringSeasons.includes(candidate.season)) &&
      candidate.totalCreditHours + course.creditHours <= 24);
    if (!term) fail(`Could not place ${course.code} within the next three terms and 24-hour limits.`);
    term.courses.push({ course: course._id, academicTerm: term.academicTerm, creditHours: course.creditHours, viaExitExam: false });
    term.totalCreditHours += course.creditHours;
  }
  const used = terms.filter((term) => term.courses.length).map(({ academicTerm, totalCreditHours, courses: termCourses }) => ({
    academicTerm, totalCreditHours, courses: termCourses,
  }));
  if (!used.length) fail("The transcript produced no remaining courses for graduation planning.");
  return used;
};

const assertNoIdentityCollision = async (fixture, advisorId) => {
  const userId = stableId(`user:${fixture.key}`);
  const studentObjectId = stableId(`student:${fixture.key}`);
  const [byId, byEmail, byUsername, byStudentId] = await Promise.all([
    User.findById(userId).lean(),
    User.findOne({ email: fixture.email }).lean(),
    User.findOne({ username: fixture.username }).lean(),
    Student.findOne({ studentId: fixture.studentId }).lean(),
  ]);
  if (byId && (byId.email !== fixture.email || byId.username !== fixture.username || byId.role !== "STUDENT")) fail(`Fixture account ID collision for ${fixture.studentId}.`);
  if (byEmail && String(byEmail._id) !== String(userId)) fail(`${fixture.email} belongs to another account.`);
  if (byUsername && String(byUsername._id) !== String(userId)) fail(`${fixture.username} belongs to another account.`);
  if (byStudentId && String(byStudentId._id) !== String(studentObjectId)) fail(`${fixture.studentId} belongs to another profile.`);
  if (byStudentId && String(byStudentId.user) !== String(userId)) fail(`${fixture.studentId} belongs to another user.`);
  const [assignment, plan] = await Promise.all([
    AdvisorAssignment.findOne({ student: studentObjectId, status: "ACTIVE" }).lean(),
    GraduationPlan.findById(stableId(`plan:${fixture.key}`)).select("student createdByAdvisor").lean(),
  ]);
  if (assignment && String(assignment.advisor) !== String(advisorId)) fail(`${fixture.studentId} already has a different active Advisor.`);
  if (plan && (String(plan.student) !== String(studentObjectId) || String(plan.createdByAdvisor) !== String(advisorId))) {
    fail(`Graduation plan fixture ID collision for ${fixture.studentId}.`);
  }
};

const createFixturePlan = (fixture, studentObjectId, advisorId, coordinatorId, planTerms, now) => {
  if (fixture.stage === "READY") return null;
  const selectedTerms = fixture.stage === "DRAFT" ? planTerms.slice(0, 1).map((term) => ({
    ...term,
    courses: term.courses.slice(0, Math.max(1, Math.ceil(term.courses.length / 2))),
    totalCreditHours: term.courses.slice(0, Math.max(1, Math.ceil(term.courses.length / 2)))
      .reduce((total, course) => total + course.creditHours, 0),
  })) : planTerms;
  const status = fixture.stage;
  const plan = {
    _id: stableId(`plan:${fixture.key}`),
    student: studentObjectId,
    createdByAdvisor: advisorId,
    status,
    terms: selectedTerms,
  };
  if (status !== "DRAFT") {
    plan.submittedAt = now;
    if (status === "ACCEPTED") {
      plan.decidedAt = now;
      plan.decidedBy = coordinatorId;
      plan.responseNote = "Seeded accepted graduation plan for student-side testing.";
    }
  }
  return plan;
};

const seedGraduationPlanStudents = async () => {
  if (!process.env.MONGODB_URI) fail("MONGODB_URI is missing from server/.env.");
  const dbName = new URL(process.env.MONGODB_URI).pathname.replace(/^\//, "");
  if (dbName !== "devs1") fail(`This fixture only runs against devs1 (found ${dbName || "no database name"}).`);
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  if (mongoose.connection.name !== "devs1") fail("Refusing unexpected database connection.");

  const now = new Date();
  const [advisorUser, coordinator, futureTerms] = await Promise.all([
    User.findOne({ email: ADVISOR_EMAIL, role: "ADVISOR", accountStatus: "ACTIVE" }).lean(),
    User.findOne({ role: "COORDINATOR", accountStatus: "ACTIVE" }).sort({ createdAt: 1, _id: 1 }).lean(),
    AcademicTerm.find({ termStartDate: { $gt: now } }).sort({ termStartDate: 1, _id: 1 }).limit(3).lean(),
  ]);
  if (!advisorUser) fail(`An active Advisor account (${ADVISOR_EMAIL}) is required.`);
  if (!coordinator) fail("An active Coordinator account is required.");
  if (futureTerms.length !== 3) fail("Three future academic terms are required; run seedAcademicTerms.js first.");
  const advisor = await Advisor.findOne({ user: advisorUser._id, advisingSystemStatus: "ACTIVE" }).lean();
  if (!advisor) fail(`${ADVISOR_EMAIL} is not an active advising-system Advisor.`);
  const allCourses = await Course.find({ majors: { $in: ["CS", "DMET"] } })
    .populate("prerequisites", "code majors").lean();
  const preflightDeadline = new Date(now);
  preflightDeadline.setUTCFullYear(preflightDeadline.getUTCFullYear() + 1);
  for (const fixture of FIXTURES) {
    await assertNoIdentityCollision(fixture, advisor._id);
    const coursesByCode = new Map(allCourses.filter((course) => course.majors?.includes(fixture.major))
      .map((course) => [course.code, course]));
    const built = buildCourseSchedule(coursesByCode, fixture.major);
    const transcript = { studentId: fixture.studentId, firstTerm: FIRST_TERM,
      advisingReasons: ["TRANSFER_STUDENT"], semesters: built.semesters };
    const validation = validateTranscripts([transcript], {
      studentsById: new Map([[fixture.studentId, {
        _id: stableId(`student:${fixture.key}`), studentId: fixture.studentId,
        studentType: "ADVISING", major: fixture.major, currentSemester: 10,
      }]]), coursesByCode,
    });
    if (validation.errors.length || validation.warnings.length) {
      fail(`${fixture.studentId} transcript preflight failed:\n- ${[...validation.errors, ...validation.warnings].join("\n- ")}`);
    }
    const planTerms = buildValidPlanTerms(
      built.required.filter((course) => built.scheduled.get(course.code) === 10), futureTerms
    );
    if (fixture.stage === "ACCEPTED" && planTerms.some((term) =>
      futureTerms.find((candidate) => String(candidate._id) === String(term.academicTerm))?.termEndDate > preflightDeadline
    )) fail("The accepted-plan fixture must finish within one year; adjust future academic terms before seeding.");
  }
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const academicTerms = new Map();
  const summaries = [];

  for (const fixture of FIXTURES) {
    const userId = stableId(`user:${fixture.key}`);
    const studentObjectId = stableId(`student:${fixture.key}`);
    const curriculum = allCourses.filter((course) => course.majors?.includes(fixture.major));
    const coursesByCode = new Map(curriculum.map((course) => [course.code, course]));
    const built = buildCourseSchedule(coursesByCode, fixture.major);
    const transcript = {
      studentId: fixture.studentId,
      firstTerm: FIRST_TERM,
      advisingReasons: ["TRANSFER_STUDENT"],
      semesters: built.semesters,
    };
    const student = {
      _id: studentObjectId,
      studentId: fixture.studentId,
      studentType: "ADVISING",
      major: fixture.major,
      currentSemester: 10,
    };
    const validated = validateTranscripts([transcript], {
      studentsById: new Map([[fixture.studentId, student]]),
      coursesByCode,
    });
    if (validated.errors.length) fail(`${fixture.studentId} transcript validation failed:\n- ${validated.errors.join("\n- ")}`);
    if (validated.warnings.length) fail(`${fixture.studentId} transcript validation warnings:\n- ${validated.warnings.join("\n- ")}`);
    const planTerms = buildValidPlanTerms(
      built.required.filter((course) => built.scheduled.get(course.code) === 10), futureTerms
    );

    for (let semester = 1; semester <= 10; semester += 1) {
      const term = termForSemester(semester);
      if (!academicTerms.has(termKey(term))) academicTerms.set(termKey(term), { ...term, ...datesForTerm(term) });
    }
    const academicTermIds = new Map();
    for (const [key, term] of academicTerms) {
      if (!academicTermIds.has(key)) {
        const saved = await AcademicTerm.findOne({ academicYear: term.academicYear, season: term.season }).select("_id").lean();
        if (saved) academicTermIds.set(key, saved._id);
      }
    }
    const records = validated.plans[0].records;
    const planData = createFixturePlan(fixture, studentObjectId, advisor._id, coordinator._id, planTerms, now);
    summaries.push({ fixture, records: records.length, remainingCourses: planTerms.flatMap((term) => term.courses).length,
      planStatus: planData?.status || "NONE" });

    if (!apply) continue;
    await User.updateOne({ _id: userId }, { $setOnInsert: {
      _id: userId, username: fixture.username, fullName: fixture.fullName, email: fixture.email,
      passwordHash, role: "STUDENT", accountStatus: "ACTIVE",
    } }, { upsert: true, runValidators: true });
    await Student.updateOne({ _id: studentObjectId }, { $setOnInsert: {
      _id: studentObjectId, user: userId, studentId: fixture.studentId, studentType: "ADVISING",
      faculty: "MET", major: fixture.major, gpa: validated.plans[0].gpa, currentSemester: 10,
      academicStanding: validated.plans[0].academicStanding, enrollmentStatus: "ACTIVE", walletBalance: 0,
      studyGroup: `${PREFIX}-${fixture.key}`, advisingReasons: validated.plans[0].advisingReasons,
    } }, { upsert: true, runValidators: true });
    const assignmentId = stableId(`assignment:${fixture.key}`);
    const existingAssignment = await AdvisorAssignment.findOne({ student: studentObjectId, status: "ACTIVE" }).lean();
    if (existingAssignment && String(existingAssignment.advisor) !== String(advisor._id)) fail(`${fixture.studentId} has another active Advisor assignment.`);
    if (!existingAssignment) {
      await AdvisorAssignment.updateOne({ _id: assignmentId }, { $setOnInsert: {
        _id: assignmentId, student: studentObjectId, advisor: advisor._id, status: "ACTIVE",
        assignedAt: now, assignedBy: coordinator._id,
      } }, { upsert: true, runValidators: true });
    }

    for (const [key, term] of academicTerms) {
      const saved = await AcademicTerm.findOneAndUpdate(
        { academicYear: term.academicYear, season: term.season }, { $setOnInsert: term },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
      academicTermIds.set(key, saved._id);
    }
    for (const [index, record] of records.entries()) {
      const recordTerm = termKey(record.term);
      const recordId = stableId(`record:${fixture.key}:${record.courseCode}:${record.attemptType}:${index}`);
      await AcademicRecord.updateOne({ _id: recordId }, { $setOnInsert: {
        _id: recordId, student: studentObjectId, course: record.course,
        academicTerm: academicTermIds.get(recordTerm), status: record.status,
        ...(record.grade ? { grade: record.grade } : {}), creditHours: record.creditHours, attemptType: record.attemptType,
      } }, { upsert: true, runValidators: true });
    }
    if (planData) await GraduationPlan.updateOne({ _id: planData._id }, { $setOnInsert: planData }, { upsert: true, runValidators: true });
  }

  console.log(`Validated ${summaries.length} new advising-student graduation fixtures for Noha Hamid.`);
  for (const item of summaries) console.log(`${item.fixture.stage}: ${item.fixture.fullName} (${item.fixture.studentId}), ${item.fixture.major}; ${item.records} validated transcript records; ${item.remainingCourses} graduation courses; plan ${item.planStatus}.`);
  if (!apply) console.log("Dry run only. Re-run with --apply to insert the fixtures into devs1.");
  else console.log(`Sign in with any fixture email and ${PASSWORD}; Coordinator review fixtures are assigned to ${ADVISOR_EMAIL}.`);
};

seedGraduationPlanStudents()
  .catch((error) => { console.error(`Graduation-plan seed failed: ${error.message}`); process.exitCode = 1; })
  .finally(() => mongoose.connection.close());
