const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");
const AdvisorAssignment = require("../models/AdvisorAssignment");

const SEASON_ORDER = { WINTER: 0, SPRING: 1, SUMMER: 2 };
const ATTEMPT_ORDER = { REGULAR: 0, FIRST_MAKEUP: 1, SECOND_MAKEUP: 2 };
const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Requirement 54 access rules: an Advising Student may only see their own
// history, while Advisors and Coordinators may see any advising student.
// `studentId` is the GUC student ID (XX-XXXXX) and is ignored for students,
// who always get their own record.
const resolveStudentForViewer = async (viewer, studentId) => {
  let student;

  if (viewer.role === "STUDENT") {
    student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
    if (!student) throw httpError(404, "No student profile is linked to this account.");
    if (student.studentType !== "ADVISING") {
      throw httpError(403, "Academic history is available to advising students only.");
    }
    return student;
  }

  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }

  student = await Student.findOne({ studentId }).populate("user", "fullName email");
  if (!student || student.studentType !== "ADVISING") {
    throw httpError(404, `No advising student with ID ${studentId} was found.`);
  }
  return student;
};

const compareTerms = (a, b) => {
  if (a.academicYear !== b.academicYear) return a.academicYear < b.academicYear ? -1 : 1;
  return SEASON_ORDER[a.season] - SEASON_ORDER[b.season];
};

const toCourseRow = (record) => ({
  recordId: String(record._id),
  courseId: String(record.course._id),
  code: record.course.code,
  name: record.course.name,
  courseType: record.course.courseType,
  creditHours: record.creditHours,
  grade: record.grade || null,
  attemptType: record.attemptType,
  status: record.status,
});

const toTermSummary = (term) => ({
  id: String(term._id),
  academicYear: term.academicYear,
  season: term.season,
});

// Records are grouped by academic term so the completed courses read like a
// transcript, oldest term first, with makeup attempts after regular ones.
const groupByTerm = (records) => {
  const groups = new Map();

  for (const record of records) {
    const key = String(record.academicTerm._id);
    if (!groups.has(key)) {
      groups.set(key, { term: toTermSummary(record.academicTerm), courses: [] });
    }
    groups.get(key).courses.push(toCourseRow(record));
  }

  return [...groups.values()]
    .sort((a, b) => compareTerms(a.term, b.term))
    .map((group) => {
      group.courses.sort(
        (a, b) =>
          ATTEMPT_ORDER[a.attemptType] - ATTEMPT_ORDER[b.attemptType] ||
          a.code.localeCompare(b.code)
      );
      return {
        ...group,
        creditHours: group.courses.reduce((sum, course) => sum + course.creditHours, 0),
      };
    });
};

const sumHours = (rows) => rows.reduce((sum, row) => sum + row.creditHours, 0);

const getAcademicHistory = async (viewer, studentId) => {
  const student = await resolveStudentForViewer(viewer, studentId);

  const [records, assignment, curriculum] = await Promise.all([
    AcademicRecord.find({ student: student._id })
      .populate("course", "code name courseType creditHours")
      .populate("academicTerm", "academicYear season")
      .lean(),
    AdvisorAssignment.findOne({ student: student._id, status: "ACTIVE" })
      .populate({ path: "advisor", populate: { path: "user", select: "fullName email" } })
      .lean(),
    Course.find({ majors: student.major })
      .populate("prerequisites", "code name")
      .sort({ recommendedSemester: 1, code: 1 })
      .lean(),
  ]);

  // A record whose course or term was deleted can no longer be placed anywhere.
  const validRecords = records.filter((record) => record.course && record.academicTerm);

  const completedRecords = validRecords.filter((record) => record.status === "COMPLETED");
  const currentRecords = validRecords.filter((record) => record.status === "CURRENT");

  const passedCourseIds = new Set(completedRecords.map((record) => String(record.course._id)));
  const currentCourseIds = new Set(currentRecords.map((record) => String(record.course._id)));

  // The most recent failed or unattended attempt of a course that has not since
  // been passed explains why it is still remaining.
  const latestUnsuccessful = new Map();
  for (const record of validRecords) {
    if (record.status !== "FAILED" && record.status !== "UNATTENDED") continue;
    const key = String(record.course._id);
    if (passedCourseIds.has(key)) continue;
    const previous = latestUnsuccessful.get(key);
    if (!previous || compareTerms(previous.academicTerm, record.academicTerm) <= 0) {
      latestUnsuccessful.set(key, record);
    }
  }

  // Remaining courses are the student's curriculum courses not yet passed or in
  // progress. Electives are a pool rather than a list of required courses, so an
  // elective only appears here when the student has an attempt to recover.
  const remainingCourses = curriculum
    .filter((course) => {
      const key = String(course._id);
      if (passedCourseIds.has(key) || currentCourseIds.has(key)) return false;
      return course.courseType !== "ELECTIVE" || latestUnsuccessful.has(key);
    })
    .map((course) => {
      const key = String(course._id);
      const lastAttempt = latestUnsuccessful.get(key);
      const prerequisites = (course.prerequisites || []).filter(Boolean);

      return {
        courseId: key,
        code: course.code,
        name: course.name,
        courseType: course.courseType,
        creditHours: course.creditHours,
        recommendedSemester: course.recommendedSemester ?? null,
        offeringSeasons: course.offeringSeasons || [],
        prerequisites: prerequisites.map((prerequisite) => ({
          code: prerequisite.code,
          name: prerequisite.name,
          completed: passedCourseIds.has(String(prerequisite._id)),
        })),
        prerequisitesMet: prerequisites.every((prerequisite) =>
          passedCourseIds.has(String(prerequisite._id))
        ),
        status: lastAttempt ? lastAttempt.status : "NOT_TAKEN",
        lastAttempt: lastAttempt
          ? {
              term: toTermSummary(lastAttempt.academicTerm),
              grade: lastAttempt.grade || null,
            }
          : null,
      };
    });

  const completedTerms = groupByTerm(completedRecords);
  const currentCourses = groupByTerm(currentRecords).flatMap((group) =>
    group.courses.map((course) => ({ ...course, term: group.term }))
  );
  const advisorUser = assignment?.advisor?.user;

  return {
    student: {
      id: String(student._id),
      studentId: student.studentId,
      fullName: student.user?.fullName || "",
      email: student.user?.email || "",
      faculty: student.faculty,
      major: student.major,
      gpa: student.gpa,
      currentSemester: student.currentSemester,
      academicStanding: student.academicStanding,
      completedHours: sumHours(completedRecords),
      advisor: advisorUser
        ? { fullName: advisorUser.fullName, email: advisorUser.email }
        : null,
    },
    completedTerms,
    currentCourses,
    remainingCourses,
    totals: {
      completedCourses: completedRecords.length,
      completedHours: sumHours(completedRecords),
      currentCourses: currentCourses.length,
      currentHours: sumHours(currentCourses),
      remainingCourses: remainingCourses.length,
      remainingHours: sumHours(remainingCourses),
    },
    generatedAt: new Date(),
  };
};

module.exports = {
  getAcademicHistory,
  resolveStudentForViewer,
};
