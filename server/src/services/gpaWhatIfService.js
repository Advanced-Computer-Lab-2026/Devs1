// Extra feature: GPA what-if / probation escape simulator.
// Projects a student's GPA from hypothetical grades and works out the worst
// grade each course can take while keeping (or reaching) good academic
// standing. Read-only: nothing is saved. All GPA maths goes through
// gpaService so a projection always agrees with the transcript.
const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");
const {
  GRADE_POINTS,
  PROBATION_THRESHOLD,
  calculateGpa,
  compareAttempts,
  standingForGpa,
} = require("./gpaService");
const { resolveStudentForViewer } = require("./academicHistoryService");

const GOOD = "GOOD_ACADEMIC_STANDING";

// Grades a student can plan for, worst first. FA (failed through absence) has
// the same points as F, so it is accepted as input but not suggested.
const GRADES_WORST_FIRST = Object.keys(GRADE_POINTS)
  .filter((grade) => grade !== "FA")
  .sort((a, b) => GRADE_POINTS[b] - GRADE_POINTS[a]);

// A planned grade is always the student's latest attempt of that course, so it
// replaces an earlier F exactly as a real retake would.
const FUTURE_ATTEMPT = { academicYear: "9999/9999", season: "SUMMER", attemptType: "SECOND_MAKEUP" };

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const toPlannedAttempt = (course, grade) => ({
  courseKey: course.courseId,
  grade,
  creditHours: course.creditHours,
  ...FUTURE_ATTEMPT,
});

// gradesByCourse maps courseId -> grade for the target courses being planned.
const projectGpa = (baseAttempts, courses, gradesByCourse) =>
  calculateGpa([
    ...baseAttempts,
    ...courses
      .filter((course) => gradesByCourse.has(course.courseId))
      .map((course) => toPlannedAttempt(course, gradesByCourse.get(course.courseId))),
  ]);

// The worst grade that still leaves the projection in good standing.
// "ANY" when even an F keeps good standing, null when even an A+ is not enough.
const worstGradeForGoodStanding = (evaluate) => {
  if (standingForGpa(evaluate(GRADES_WORST_FIRST[0])) === GOOD) return "ANY";
  for (const grade of GRADES_WORST_FIRST.slice(1)) {
    if (standingForGpa(evaluate(grade)) === GOOD) return grade;
  }
  return null;
};

// Per-course sensitivity only makes sense once every other target course has a
// planned grade; otherwise unset courses would be silently dropped from the GPA.
const hasAllOtherGrades = (courses, plannedGrades, courseId) =>
  courses.every((course) => course.courseId === courseId || plannedGrades.has(course.courseId));

const worstGradeToStayGood = (baseAttempts, courses, plannedGrades, courseId) => {
  if (!hasAllOtherGrades(courses, plannedGrades, courseId)) return "PENDING";
  return worstGradeForGoodStanding((grade) => {
    const grades = new Map(plannedGrades);
    grades.set(courseId, grade);
    return projectGpa(baseAttempts, courses, grades);
  });
};

const uniformWorstGrade = (baseAttempts, courses) =>
  worstGradeForGoodStanding((grade) =>
    projectGpa(baseAttempts, courses, new Map(courses.map((course) => [course.courseId, grade])))
  );

// Students use /me and always get their own record, advising or normal.
// Advisors and Coordinators follow the academic-history access rule.
const resolveStudent = async (viewer, studentId) => {
  if (viewer.role !== "STUDENT") return resolveStudentForViewer(viewer, studentId);

  const student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
  if (!student) throw httpError(404, "No student profile is linked to this account.");
  return student;
};

const escapeMessage = (currentStanding, reachable, uniform) => {
  if (!reachable) {
    return "Good academic standing cannot be reached this term, even with A+ in every course.";
  }
  if (uniform === "ANY") return "The student stays in good academic standing whatever the grades.";
  const verb = currentStanding === GOOD ? "stays in" : "reaches";
  return `With ${uniform} or better in every course, the student ${verb} good academic standing.`;
};

const simulateGpaWhatIf = async (viewer, studentId, { hypotheticals = [] } = {}) => {
  const student = await resolveStudent(viewer, studentId);

  const records = (
    await AcademicRecord.find({ student: student._id })
      .populate("course", "code name creditHours")
      .populate("academicTerm", "academicYear season")
      .lean()
  ).filter((record) => record.course && record.academicTerm);

  const baseAttempts = records
    .filter((record) => record.status !== "CURRENT")
    .map((record) => ({
      courseKey: String(record.course._id),
      grade: record.grade,
      creditHours: record.creditHours,
      academicYear: record.academicTerm.academicYear,
      season: record.academicTerm.season,
      attemptType: record.attemptType,
    }));

  // The latest graded attempt of each course, shown as "previous grade".
  const latestAttempt = new Map();
  for (const attempt of baseAttempts) {
    if (!Object.hasOwn(GRADE_POINTS, attempt.grade)) continue;
    const before = latestAttempt.get(attempt.courseKey);
    if (!before || compareAttempts(before, attempt) < 0) latestAttempt.set(attempt.courseKey, attempt);
  }

  // Target courses: every in-progress course, then any extra planned course.
  const courses = [];
  const seen = new Set();
  for (const record of records.filter((r) => r.status === "CURRENT")) {
    const courseId = String(record.course._id);
    if (seen.has(courseId)) continue;
    seen.add(courseId);
    courses.push({
      courseId,
      code: record.course.code,
      name: record.course.name,
      creditHours: record.creditHours,
      source: "CURRENT",
    });
  }

  const extraIds = [...new Set(hypotheticals.map((item) => item.courseId))].filter((id) => !seen.has(id));
  if (extraIds.length) {
    const recordCourseIds = new Set(records.map((record) => String(record.course._id)));
    const extraCourses = await Course.find({ _id: { $in: extraIds } }, "code name creditHours majors").lean();
    const byId = new Map(extraCourses.map((course) => [String(course._id), course]));

    for (const courseId of extraIds) {
      const course = byId.get(courseId);
      const inCurriculum = course && (course.majors || []).includes(student.major);
      if (!course || (!inCurriculum && !recordCourseIds.has(courseId))) {
        throw httpError(400, "A planned course must be in the student's curriculum or academic record.");
      }
      courses.push({
        courseId,
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
        source: latestAttempt.has(courseId) ? "RETAKE" : "NEW",
      });
    }
  }

  const plannedGrades = new Map(hypotheticals.map((item) => [item.courseId, item.grade]));
  const currentGpa = calculateGpa(baseAttempts);
  const projectedGpa = projectGpa(baseAttempts, courses, plannedGrades);
  const currentStanding = standingForGpa(currentGpa);
  const uniform = courses.length ? uniformWorstGrade(baseAttempts, courses) : null;
  const reachable = courses.length ? uniform !== null : currentStanding === GOOD;

  return {
    student: {
      studentId: student.studentId,
      fullName: student.user?.fullName || null,
      major: student.major,
      studentType: student.studentType,
    },
    threshold: PROBATION_THRESHOLD,
    gradeScale: GRADES_WORST_FIRST.slice().reverse(),
    current: { gpa: currentGpa, academicStanding: currentStanding },
    projected: {
      gpa: projectedGpa,
      academicStanding: standingForGpa(projectedGpa),
      plannedCourseCount: plannedGrades.size,
      totalCourseCount: courses.length,
      delta:
        projectedGpa === null || currentGpa === null
          ? null
          : Math.round((projectedGpa - currentGpa) * 100) / 100,
    },
    courses: courses.map((course) => ({
      ...course,
      previousGrade: latestAttempt.get(course.courseId)?.grade || null,
      hypotheticalGrade: plannedGrades.get(course.courseId) || null,
      worstGradeToStayGood: worstGradeToStayGood(baseAttempts, courses, plannedGrades, course.courseId),
    })),
    escapePlan: {
      reachable,
      uniformWorstGrade: uniform,
      message: courses.length
        ? escapeMessage(currentStanding, reachable, uniform)
        : "There are no current courses to plan. Add a course to simulate a retake.",
    },
    generatedAt: new Date().toISOString(),
  };
};

module.exports = {
  simulateGpaWhatIf,
  worstGradeForGoodStanding,
  GRADES_WORST_FIRST,
};
