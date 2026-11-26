const { isPassingGrade } = require("./gpaService");
const { semesterForMajor } = require("./curriculumService");
const { normalizeCourseCode } = require("../utils/courseCode");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");

// Requirement 59: every English course, including Research Paper Writing, must
// be complete before the bachelor project can be taken.
const ENGLISH_COURSE_CODES = ["AS 102", "SM 101", "CPS 402", "RPW 401"];

// Requirement 60: humanities are German courses, Seminar, Introduction to
// Management and Project Management. Other core courses count as core; no
// other course type may be taken with the project.
const HUMANITIES_COURSE_CODES = new Set(["MNGT 601", "HUMA 1001"]);

const COMPANION_LIMITS = { maxCourses: 4, maxCore: 2, maxHumanities: 2 };

const BACHELOR_SEASONS = ["WINTER", "SPRING"];

// The bachelor project is only for students in semester 7 or later.
const MINIMUM_BACHELOR_SEMESTER = 7;

// Normal students complete the default semester-8 project before semester 9.
const hasCompletedDefaultBachelorProject = (student) =>
  student.studentType === "NORMAL" && student.currentSemester >= 9;

const completedBachelorProject = () => ({
  status: "DONE",
  eligible: false,
  reasons: [],
  failedCourses: [],
  incompleteCourses: [],
  missingEnglishCourses: [],
});

// Requirement 60: a project whose season matches the draft's term is taken in
// that term and uses its whole allowance. A project for the other season is
// only planned for the next term of that season, so this draft stays normal.
const bachelorProjectTakenInTerm = (schedule, term) =>
  Boolean(schedule?.bachelorProject && term && schedule.bachelorProject.season === term.season);

const bachelorCompanionCategory = (course) => {
  if (!course) return null;
  // Eligible-course and extra-hours options already carry their category.
  if (course.bachelorCategory !== undefined) return course.bachelorCategory;
  const code = normalizeCourseCode(course.code);
  if (/^DE \d+$/.test(code) || HUMANITIES_COURSE_CODES.has(code) || /\bseminar\b/i.test(course.name || "")) {
    return "HUMANITIES";
  }
  return course.courseType === "CORE" ? "CORE" : null;
};

const countCompanions = (courses) => {
  const categories = courses.map(bachelorCompanionCategory);
  return {
    total: courses.length,
    core: categories.filter((category) => category === "CORE").length,
    humanities: categories.filter((category) => category === "HUMANITIES").length,
    notAllowed: categories.filter((category) => !category).length,
  };
};

const companionLimitMessage = (counts) => {
  if (counts.notAllowed) return "Only core and humanities courses can be taken with the bachelor project.";
  if (counts.total > COMPANION_LIMITS.maxCourses) return "At most four courses can be taken with the bachelor project.";
  if (counts.core > COMPANION_LIMITS.maxCore) return "At most two core courses can be taken with the bachelor project.";
  if (counts.humanities > COMPANION_LIMITS.maxHumanities) {
    return "At most two humanities courses can be taken with the bachelor project.";
  }
  return "";
};

// Requirement 59: completion of every semester 1-6 course of the student's
// major and every English course. One or two failed (F or FA) courses from
// semesters 1-6 are tolerated when all English courses are complete; a course
// that was never attempted is not complete.
const evaluateBachelorEligibility = ({ student, records, catalogue }) => {
  if (hasCompletedDefaultBachelorProject(student)) return completedBachelorProject();
  const validRecords = records.filter((record) => record.course && record.status !== "CURRENT");
  const passed = new Set(validRecords
    .filter((record) => record.status === "COMPLETED" || isPassingGrade(record.grade))
    .map((record) => String(record.course._id || record.course)));
  const attempted = new Set(validRecords
    .filter((record) => ["FAILED", "UNATTENDED"].includes(record.status) || ["F", "FA"].includes(record.grade))
    .map((record) => String(record.course._id || record.course)));

  const curriculum = catalogue.filter((course) => {
    if (course.courseType === "ELECTIVE" || (course.faculty && course.faculty !== student.faculty)) return false;
    if (course.majors?.length && !course.majors.includes(student.major)) return false;
    const semester = semesterForMajor(course, student.major);
    return Number.isInteger(semester) && semester >= 1 && semester <= 6;
  });

  const summary = (course) => ({ courseId: String(course._id), code: course.code, name: course.name });
  const failedCourses = [];
  const incompleteCourses = [];
  for (const course of curriculum) {
    const key = String(course._id);
    if (passed.has(key)) continue;
    (attempted.has(key) ? failedCourses : incompleteCourses).push(summary(course));
  }

  const catalogueByCode = new Map(catalogue.map((course) => [normalizeCourseCode(course.code), course]));
  const missingEnglishCourses = ENGLISH_COURSE_CODES
    .filter((code) => {
      const course = catalogueByCode.get(code);
      return !course || !passed.has(String(course._id));
    })
    .map((code) => {
      const course = catalogueByCode.get(code);
      return course ? summary(course) : { courseId: null, code, name: "" };
    });

  const reasons = [];
  if (!(student.currentSemester >= MINIMUM_BACHELOR_SEMESTER)) {
    reasons.push(`The bachelor project starts from semester ${MINIMUM_BACHELOR_SEMESTER}; the student is in semester ${student.currentSemester ?? "unknown"}.`);
  }
  if (missingEnglishCourses.length) {
    reasons.push(`English courses not completed: ${missingEnglishCourses.map((course) => course.code).join(", ")}.`);
  }
  if (incompleteCourses.length) {
    reasons.push(`Semester 1-6 courses not yet taken: ${incompleteCourses.map((course) => course.code).join(", ")}.`);
  }
  if (failedCourses.length > 2) {
    reasons.push(`More than two failed semester 1-6 courses: ${failedCourses.map((course) => course.code).join(", ")}.`);
  }

  const byCode = (a, b) => a.code.localeCompare(b.code);
  return {
    status: reasons.length === 0 ? "ELIGIBLE" : "NOT_ELIGIBLE",
    eligible: reasons.length === 0,
    // Students who have not reached semester 6 need the availability rule,
    // rather than a list of courses they have not reached yet.
    reasons: Number.isInteger(student.currentSemester) && student.currentSemester >= 1 && student.currentSemester <= 5
      ? ["The bachelor project becomes available after semester 6, subject to the completion requirements for semesters 1-6 and all English courses."]
      : reasons,
    failedCourses: failedCourses.sort(byCode),
    incompleteCourses: incompleteCourses.sort(byCode),
    missingEnglishCourses,
  };
};

// Reuse the same transcript and catalogue rules for both student types.
const loadBachelorEligibility = async ({ student, records, session = null }) => {
  if (hasCompletedDefaultBachelorProject(student)) return completedBachelorProject();
  const read = (query) => session ? query.session(session) : query;
  const [catalogue, history] = await Promise.all([
    read(Course.find({ faculty: student.faculty })
      .select("code name courseType faculty majors recommendedSemester majorSemesters")).lean(),
    records || read(AcademicRecord.find({ student: student._id })
      .populate("course", "code").populate("academicTerm", "season")).lean(),
  ]);
  const result = evaluateBachelorEligibility({ student, records: history, catalogue });
  if (history.some((record) => record.course === null || record.academicTerm === null)) {
    result.eligible = false;
    result.status = "NOT_ELIGIBLE";
    result.reasons.push("The academic history has an invalid course or term reference and must be corrected first.");
  }
  return result;
};

module.exports = {
  loadBachelorEligibility,
  BACHELOR_SEASONS,
  COMPANION_LIMITS,
  MINIMUM_BACHELOR_SEMESTER,
  bachelorProjectTakenInTerm,
  ENGLISH_COURSE_CODES,
  bachelorCompanionCategory,
  countCompanions,
  companionLimitMessage,
  evaluateBachelorEligibility,
};
