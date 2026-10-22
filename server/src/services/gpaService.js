// GUC (German) grading scale: 0.7 is the best grade and 4.0 the worst pass.
// F is a failed exam and FA a course failed through absence (unattended); both
// count as 5.0 in the GPA until the course is passed.
const GRADE_POINTS = {
  "A+": 0.7,
  A: 1.0,
  "A-": 1.3,
  "B+": 1.7,
  B: 2.0,
  "B-": 2.3,
  "C+": 2.7,
  C: 3.0,
  "C-": 3.3,
  "D+": 3.7,
  D: 4.0,
  F: 5.0,
  FA: 5.0,
};

const FAILING_GRADES = new Set(["F", "FA"]);

// A GPA of 3.70 or worse places the student on probation.
const PROBATION_THRESHOLD = 3.7;

const SEASON_ORDER = { WINTER: 0, SPRING: 1, SUMMER: 2 };
const ATTEMPT_ORDER = { REGULAR: 0, FIRST_MAKEUP: 1, SECOND_MAKEUP: 2 };

const isPassingGrade = (grade) => Object.hasOwn(GRADE_POINTS, grade) && !FAILING_GRADES.has(grade);

// Orders two attempts in time: by academic term, then regular before makeups.
const compareAttempts = (a, b) => {
  if (a.academicYear !== b.academicYear) return a.academicYear < b.academicYear ? -1 : 1;
  if (a.season !== b.season) return SEASON_ORDER[a.season] - SEASON_ORDER[b.season];
  return ATTEMPT_ORDER[a.attemptType] - ATTEMPT_ORDER[b.attemptType];
};

// Weighted by credit hours, counting only the latest graded attempt of each
// course, so a failure stops counting once the course is passed.
// Each attempt is { courseKey, grade, creditHours, academicYear, season, attemptType }.
const calculateGpa = (attempts) => {
  const latestByCourse = new Map();

  for (const attempt of attempts) {
    if (!Object.hasOwn(GRADE_POINTS, attempt.grade)) continue;
    const previous = latestByCourse.get(attempt.courseKey);
    if (!previous || compareAttempts(previous, attempt) < 0) {
      latestByCourse.set(attempt.courseKey, attempt);
    }
  }

  let weightedPoints = 0;
  let hours = 0;
  for (const attempt of latestByCourse.values()) {
    weightedPoints += GRADE_POINTS[attempt.grade] * attempt.creditHours;
    hours += attempt.creditHours;
  }

  return hours === 0 ? null : Math.round((weightedPoints / hours) * 100) / 100;
};

const standingForGpa = (gpa) =>
  gpa !== null && gpa >= PROBATION_THRESHOLD ? "PROBATION" : "GOOD_ACADEMIC_STANDING";

module.exports = {
  GRADE_POINTS,
  FAILING_GRADES,
  PROBATION_THRESHOLD,
  isPassingGrade,
  compareAttempts,
  calculateGpa,
  standingForGpa,
};
