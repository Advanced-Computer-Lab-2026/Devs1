// Full advising-student fixtures for graduation-plan creation and decisions.
// Run from server: node scripts/seeds/seedGraduationPlanDecisionStudents.js [--apply]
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

const PREFIX = "GRADUATION-PLAN-DECISION-DEMO-V1";
const ADVISOR_EMAIL = "noha.hamid@guc.edu.eg";
const PASSWORD = "Test1234!";
const FIRST_TERM = { academicYear: "2016/2017", season: "WINTER" };
const FIXTURES = [
  { key: "IBRAHIM", studentId: "99-99301", fullName: "Ibrahim Amr", username: "ibrahim.amr.gradplan", email: "ibrahim.amr.graduation@student.guc.edu.eg", major: "CS", currentSemester: 10, stage: "SUBMITTED" },
  { key: "HANA", studentId: "99-99302", fullName: "Hana Sherif", username: "hana.sherif.gradplan", email: "hana.sherif.graduation@student.guc.edu.eg", major: "DMET", currentSemester: 10, stage: "READY" },
  { key: "SEIF", studentId: "99-99303", fullName: "Seif Mohamed", username: "seif.mohamed.gradplan", email: "seif.mohamed.graduation@student.guc.edu.eg", major: "DMET", currentSemester: 10, stage: "SUBMITTED" },
  { key: "JANA", studentId: "99-99304", fullName: "Jana Ramy", username: "jana.ramy.gradplan", email: "jana.ramy.graduation@student.guc.edu.eg", major: "DMET", currentSemester: 8, stage: "READY" },
];
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) {
  console.error("Usage: node scripts/seeds/seedGraduationPlanDecisionStudents.js [--apply]");
  process.exit(1);
}
const apply = args.includes("--apply");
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

const buildCourseSchedule = (coursesByCode, major, currentSemester) => {
  const required = [...coursesByCode.values()].filter((course) =>
    course.majors?.includes(major) && course.courseType !== "ELECTIVE");
  const scheduled = new Map();
  const visiting = new Set();
  const scheduleCourse = (course) => {
    if (scheduled.has(course.code)) return scheduled.get(course.code);
    if (visiting.has(course.code)) fail(`Prerequisite cycle at ${course.code}.`);
    visiting.add(course.code);
    const baseSemester = semesterForMajor(course, major);
    if (!Number.isInteger(baseSemester) || baseSemester < 1 || baseSemester > 10) {
      fail(`${course.code} has no valid ${major} curriculum semester.`);
    }
    const prerequisites = (course.prerequisites || []).map((prerequisite) => {
      const parent = coursesByCode.get(prerequisite.code);
      if (!parent || !parent.majors?.includes(major)) fail(`${course.code} has invalid prerequisite ${prerequisite.code}.`);
      return scheduleCourse(parent);
    });
    let semester = Math.max(baseSemester, ...prerequisites.map((value) => value + 1));
    if (course.courseType !== "ELECTIVE") while (semester % 2 !== baseSemester % 2) semester += 1;
    if (semester > 10) fail(`${course.code} cannot fit in the 10-semester ${major} curriculum.`);
    scheduled.set(course.code, semester);
    visiting.delete(course.code);
    return semester;
  };
  required.forEach(scheduleCourse);

  const semesters = Array.from({ length: currentSemester }, (_, index) => ({
    semester: index + 1,
    ...(index === currentSemester - 1 ? { current: true } : {}),
    courses: [],
  }));
  for (const course of required) {
    const semester = scheduled.get(course.code);
    if (semester < currentSemester) semesters[semester - 1].courses.push([course.code, "B"]);
  }
  return { required, scheduled, semesters };
};

const buildValidPlanTerms = (courses, futureTerms, completedCourseIds) => {
  const terms = futureTerms.map((term) => ({
    academicTerm: term._id,
    academicYear: term.academicYear,
    season: term.season,
    termEndDate: term.termEndDate,
    totalCreditHours: 0,
    courses: [],
  }));
  const ordered = [...courses].sort((a, b) =>
    (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99) || a.code.localeCompare(b.code));
  const assigned = new Set();
  for (const course of ordered) {
    for (const prerequisite of course.prerequisites || []) {
      if (!completedCourseIds.has(String(prerequisite?._id || prerequisite))) {
        fail(`${course.code} has a prerequisite that is not complete before the planned terms.`);
      }
    }
    const term = terms.find((candidate) =>
      (!course.offeringSeasons?.length || course.offeringSeasons.includes(candidate.season)) &&
      candidate.totalCreditHours + course.creditHours <= 24);
    if (!term) fail(`Could not place ${course.code} within the next three terms and 24-hour limits.`);
    if (assigned.has(String(course._id))) fail(`${course.code} was assigned more than once.`);
    assigned.add(String(course._id));
    term.courses.push({ course: course._id, academicTerm: term.academicTerm, creditHours: course.creditHours, viaExitExam: false });
    term.totalCreditHours += course.creditHours;
  }
  if (assigned.size !== courses.length) fail("The submitted plan does not place every remaining required course.");
  const used = terms.filter((term) => term.courses.length).map(({ academicTerm, totalCreditHours, courses: termCourses }) => ({
    academicTerm, totalCreditHours, courses: termCourses,
  }));
  if (!used.length) fail("The transcript produced no remaining courses for graduation planning.");
  return used;
};

const assertNoIdentityCollision = async (fixture, advisorId) => {
  const userId = stableId(`user:${fixture.key}`);
  const studentObjectId = stableId(`student:${fixture.key}`);
  const [byId, byEmail, byUsername, byStudentId, assignment, plan] = await Promise.all([
    User.findById(userId).lean(),
    User.findOne({ email: fixture.email }).lean(),
    User.findOne({ username: fixture.username }).lean(),
    Student.findOne({ studentId: fixture.studentId }).lean(),
    AdvisorAssignment.findOne({ student: studentObjectId, status: "ACTIVE" }).lean(),
    GraduationPlan.findById(stableId(`plan:${fixture.key}`)).select("student createdByAdvisor").lean(),
  ]);
  if (byId && (byId.email !== fixture.email || byId.username !== fixture.username || byId.role !== "STUDENT")) fail(`Account ID collision for ${fixture.studentId}.`);
  if (byEmail && String(byEmail._id) !== String(userId)) fail(`${fixture.email} belongs to another account.`);
  if (byUsername && String(byUsername._id) !== String(userId)) fail(`${fixture.username} belongs to another account.`);
  if (byStudentId && (String(byStudentId._id) !== String(studentObjectId) || String(byStudentId.user) !== String(userId))) fail(`${fixture.studentId} belongs to another student profile.`);
  if (assignment && String(assignment.advisor) !== String(advisorId)) fail(`${fixture.studentId} already has a different active Advisor.`);
  if (plan && (String(plan.student) !== String(studentObjectId) || String(plan.createdByAdvisor) !== String(advisorId))) fail(`Graduation plan ID collision for ${fixture.studentId}.`);
};

const seedGraduationPlanDecisionStudents = async () => {
  if (!process.env.MONGODB_URI) fail("MONGODB_URI is missing from server/.env.");
  const databaseName = new URL(process.env.MONGODB_URI).pathname.replace(/^\//, "");
  if (databaseName !== "devs1") fail(`This fixture only runs against devs1 (found ${databaseName || "no database name"}).`);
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
  for (const fixture of FIXTURES) await assertNoIdentityCollision(fixture, advisor._id);

  const oneYearDeadline = new Date(now);
  oneYearDeadline.setUTCFullYear(oneYearDeadline.getUTCFullYear() + 1);
  const prepared = [];
  for (const fixture of FIXTURES) {
    const studentObjectId = stableId(`student:${fixture.key}`);
    const curriculum = allCourses.filter((course) => course.majors?.includes(fixture.major)).map((course) => ({
      ...course,
      prerequisiteCodes: (course.prerequisites || []).map((prerequisite) => prerequisite.code),
    }));
    const coursesByCode = new Map(curriculum.map((course) => [course.code, course]));
    const built = buildCourseSchedule(coursesByCode, fixture.major, fixture.currentSemester);
    const transcript = {
      studentId: fixture.studentId,
      firstTerm: FIRST_TERM,
      advisingReasons: ["TRANSFER_STUDENT"],
      semesters: built.semesters,
    };
    const validation = validateTranscripts([transcript], {
      studentsById: new Map([[fixture.studentId, {
        _id: studentObjectId, studentId: fixture.studentId, studentType: "ADVISING",
        major: fixture.major, currentSemester: fixture.currentSemester,
      }]]),
      coursesByCode,
    });
    if (validation.errors.length) fail(`${fixture.studentId} transcript validation failed:\n- ${validation.errors.join("\n- ")}`);
    if (validation.warnings.length) fail(`${fixture.studentId} transcript validation warnings:\n- ${validation.warnings.join("\n- ")}`);
    const history = validation.plans[0];
    const completedCourseIds = new Set(history.records.filter((record) => record.status === "COMPLETED").map((record) => String(record.course)));
    const remainingCourses = built.required.filter((course) => built.scheduled.get(course.code) >= fixture.currentSemester);
    const planTerms = fixture.stage === "SUBMITTED"
      ? buildValidPlanTerms(remainingCourses, futureTerms, completedCourseIds) : [];
    if (fixture.stage === "SUBMITTED" && planTerms.some((term) =>
      futureTerms.find((candidate) => String(candidate._id) === String(term.academicTerm))?.termEndDate > oneYearDeadline
    )) fail(`${fixture.fullName}'s plan must finish within one year so a Coordinator can accept it.`);
    prepared.push({ fixture, studentObjectId, history, planTerms, remainingCourses });
  }

  console.log(`Validated ${prepared.length} full student profiles and graduation-plan fixtures for Noha Hamid.`);
  for (const { fixture, history, remainingCourses } of prepared) {
    console.log(`${fixture.stage}: ${fixture.fullName} (${fixture.studentId}), ${fixture.major}, semester ${fixture.currentSemester}; ${history.records.length} validated transcript records; ${remainingCourses.length} remaining courses.`);
  }
  if (!apply) {
    console.log("Dry run only. Re-run with --apply to insert the fixtures into devs1.");
    return;
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const academicTerms = new Map();
  for (let semester = 1; semester <= 10; semester += 1) {
    const term = termForSemester(semester);
    academicTerms.set(termKey(term), { ...term, ...datesForTerm(term) });
  }
  const academicTermIds = new Map();
  for (const [key, term] of academicTerms) {
    const saved = await AcademicTerm.findOneAndUpdate(
      { academicYear: term.academicYear, season: term.season }, { $setOnInsert: term },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    academicTermIds.set(key, saved._id);
  }

  for (const { fixture, studentObjectId, history, planTerms } of prepared) {
    const userId = stableId(`user:${fixture.key}`);
    await User.updateOne({ _id: userId }, { $setOnInsert: {
      _id: userId, username: fixture.username, fullName: fixture.fullName, email: fixture.email,
      passwordHash, role: "STUDENT", accountStatus: "ACTIVE",
    } }, { upsert: true, runValidators: true });
    await Student.updateOne({ _id: studentObjectId }, { $setOnInsert: {
      _id: studentObjectId, user: userId, studentId: fixture.studentId, studentType: "ADVISING",
      faculty: "MET", major: fixture.major, gpa: history.gpa, currentSemester: fixture.currentSemester,
      academicStanding: history.academicStanding, enrollmentStatus: "ACTIVE", walletBalance: 0,
      studyGroup: `${PREFIX}-${fixture.key}`, advisingReasons: history.advisingReasons,
    } }, { upsert: true, runValidators: true });

    const assignmentId = stableId(`assignment:${fixture.key}`);
    const existingAssignment = await AdvisorAssignment.findOne({ student: studentObjectId, status: "ACTIVE" }).lean();
    if (!existingAssignment) await AdvisorAssignment.updateOne({ _id: assignmentId }, { $setOnInsert: {
      _id: assignmentId, student: studentObjectId, advisor: advisor._id, status: "ACTIVE",
      assignedAt: now, assignedBy: coordinator._id,
    } }, { upsert: true, runValidators: true });

    for (const [index, record] of history.records.entries()) {
      const recordId = stableId(`record:${fixture.key}:${record.courseCode}:${record.attemptType}:${index}`);
      await AcademicRecord.updateOne({ _id: recordId }, { $setOnInsert: {
        _id: recordId, student: studentObjectId, course: record.course,
        academicTerm: academicTermIds.get(termKey(record.term)), status: record.status,
        ...(record.grade ? { grade: record.grade } : {}), creditHours: record.creditHours, attemptType: record.attemptType,
      } }, { upsert: true, runValidators: true });
    }

    if (fixture.stage === "SUBMITTED") {
      const planId = stableId(`plan:${fixture.key}`);
      await GraduationPlan.updateOne({ _id: planId }, { $setOnInsert: {
        _id: planId, student: studentObjectId, createdByAdvisor: advisor._id,
        status: "SUBMITTED", submittedAt: now, terms: planTerms,
      } }, { upsert: true, runValidators: true });
    }
  }

  console.log("Inserted advising-student fixtures. Ibrahim and Seif have submitted plans; Hana and Jana are ready to create plans.");
  console.log(`Student login password: ${PASSWORD}; all students are assigned to ${ADVISOR_EMAIL}.`);
};

seedGraduationPlanDecisionStudents()
  .catch((error) => { console.error(`Graduation-plan decision seed failed: ${error.message}`); process.exitCode = 1; })
  .finally(() => mongoose.connection.close());
