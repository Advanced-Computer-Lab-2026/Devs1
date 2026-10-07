const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const { calculateGpa, compareAttempts, standingForGpa } = require("./gpaService");
const { semesterForMajor } = require("./curriculumService");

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
  isRetake: Boolean(record.isRetake),
});

const toTermSummary = (term) => ({
  id: String(term._id),
  academicYear: term.academicYear,
  season: term.season,
});

const sumHours = (rows) => rows.reduce((sum, row) => sum + row.creditHours, 0);

// Records are grouped by academic term so the history reads like a transcript,
// oldest term first, each course's makeups right after its regular attempt.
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
      // A course's regular attempt and its makeups sit next to each other.
      group.courses.sort(
        (a, b) =>
          a.code.localeCompare(b.code) ||
          ATTEMPT_ORDER[a.attemptType] - ATTEMPT_ORDER[b.attemptType]
      );
      const hoursByCourse = new Map(group.courses.map((course) => [course.code, course.creditHours]));
      return {
        ...group,
        // Hours passed in this term, out of the hours of every course attempted.
        creditHours: sumHours(group.courses.filter((course) => course.status === "COMPLETED")),
        attemptedHours: [...hoursByCourse.values()].reduce((sum, hours) => sum + hours, 0),
      };
    });
};

const getAcademicHistory = async (viewer, studentId) => {
  const student = await resolveStudentForViewer(viewer, studentId);

  const [records, assignment, curriculum] = await Promise.all([
    AcademicRecord.find({ student: student._id })
      .populate("course", "code name courseType creditHours")
      .populate("academicTerm", "academicYear season")
      .lean(),
    // Requirement 15: include the currently assigned Advisor's name and email
    // in this student's academic-history response for the student-facing page.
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

  const attemptOf = (record) => ({
    courseKey: String(record.course._id),
    grade: record.grade,
    creditHours: record.creditHours,
    academicYear: record.academicTerm.academicYear,
    season: record.academicTerm.season,
    attemptType: record.attemptType,
  });

  // A regular attempt in a later term than the course's first attempt is a retake.
  const firstTermByCourse = new Map();
  for (const record of validRecords) {
    const key = String(record.course._id);
    const first = firstTermByCourse.get(key);
    if (!first || compareTerms(record.academicTerm, first) < 0) {
      firstTermByCourse.set(key, record.academicTerm);
    }
  }
  for (const record of validRecords) {
    record.isRetake =
      record.attemptType === "REGULAR" &&
      compareTerms(firstTermByCourse.get(String(record.course._id)), record.academicTerm) < 0;
  }

  // GPA and standing follow from the grades (latest attempt of each course), so
  // the page and the PDF can never disagree with the transcript. The stored value
  // is only used for a student with no graded course yet.
  const calculatedGpa = calculateGpa(
    validRecords.filter((record) => record.status !== "CURRENT").map(attemptOf)
  );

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
    if (!previous || compareAttempts(attemptOf(previous), attemptOf(record)) < 0) {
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
        recommendedSemester: semesterForMajor(course, student.major),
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
    })
    // Sorted by the semester for this student's major, which can differ from
    // the catalogue's default order.
    .sort(
      (a, b) =>
        (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99) || a.code.localeCompare(b.code)
    );

  // Every graded attempt stays in the term it was taken, so a failed grade is
  // kept in its original semester and a retake appears in the semester it was
  // passed. The GPA above still counts only the latest attempt of each course.
  const completedTerms = groupByTerm(
    validRecords.filter((record) => record.status !== "CURRENT")
  );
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
      gpa: calculatedGpa ?? student.gpa,
      currentSemester: student.currentSemester,
      academicStanding: calculatedGpa === null ? student.academicStanding : standingForGpa(calculatedGpa),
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

const ACADEMIC_YEAR_PATTERN = /^\d{4}\/\d{4}$/;

// The five columns of a GUC transcript year: regular results by season, then
// the makeup results of the whole year.
const TRANSCRIPT_SECTIONS = [
  { key: "WINTER", label: "Winter", matches: (r) => r.attemptType === "REGULAR" && r.academicTerm.season === "WINTER" },
  { key: "SPRING", label: "Spring", matches: (r) => r.attemptType === "REGULAR" && r.academicTerm.season === "SPRING" },
  { key: "SUMMER", label: "Summer", matches: (r) => r.attemptType === "REGULAR" && r.academicTerm.season === "SUMMER" },
  { key: "FIRST_MAKEUP", label: "First makeup", matches: (r) => r.attemptType === "FIRST_MAKEUP" },
  { key: "SECOND_MAKEUP", label: "Second makeup", matches: (r) => r.attemptType === "SECOND_MAKEUP" },
];

// Requirement 55: the transcript of one academic year the student attended.
// Access follows requirement 54 (resolveStudentForViewer): a student always gets
// their own record, whatever student ID is sent.
const getTranscriptForYear = async (viewer, studentId, requestedYear) => {
  const student = await resolveStudentForViewer(viewer, studentId);

  if (requestedYear && !ACADEMIC_YEAR_PATTERN.test(requestedYear)) {
    throw httpError(400, "Academic years use the YYYY/YYYY format, for example 2024/2025.");
  }

  const records = (
    await AcademicRecord.find({ student: student._id })
      .populate("course", "code name courseType creditHours")
      .populate("academicTerm", "academicYear season")
      .lean()
  ).filter((record) => record.course && record.academicTerm);

  // Attended years are the years the student has any record in, oldest first.
  const attendedYears = [...new Set(records.map((record) => record.academicTerm.academicYear))].sort();

  // Without a requested year, open the most recent year that has results; a
  // year with only in-progress courses is still selectable.
  const yearsWithResults = attendedYears.filter((year) =>
    records.some((record) => record.academicTerm.academicYear === year && record.status !== "CURRENT")
  );
  const academicYear =
    requestedYear || yearsWithResults[yearsWithResults.length - 1] || attendedYears[attendedYears.length - 1] || null;
  if (academicYear && !attendedYears.includes(academicYear)) {
    throw httpError(404, `The student did not attend the ${academicYear} academic year.`);
  }

  // Same rule as the academic history: a regular attempt in a later term than
  // the course's first attempt is a retake.
  const firstTermByCourse = new Map();
  for (const record of records) {
    const key = String(record.course._id);
    const first = firstTermByCourse.get(key);
    if (!first || compareTerms(record.academicTerm, first) < 0) firstTermByCourse.set(key, record.academicTerm);
  }

  const yearRecords = records.filter((record) => record.academicTerm.academicYear === academicYear);

  const sections = TRANSCRIPT_SECTIONS.map(({ key, label, matches }) => {
    const courses = yearRecords
      .filter(matches)
      .map((record) => ({
        ...toCourseRow({
          ...record,
          isRetake:
            record.attemptType === "REGULAR" &&
            compareTerms(firstTermByCourse.get(String(record.course._id)), record.academicTerm) < 0,
        }),
        season: record.academicTerm.season,
      }))
      .sort((a, b) => SEASON_ORDER[a.season] - SEASON_ORDER[b.season] || a.code.localeCompare(b.code));

    return {
      key,
      label,
      courses,
      creditHoursPassed: sumHours(courses.filter((course) => course.status === "COMPLETED")),
    };
  });

  return {
    student: {
      studentId: student.studentId,
      fullName: student.user?.fullName || "",
      major: student.major,
    },
    attendedYears,
    academicYear,
    sections,
    totals: {
      results: sections.reduce((sum, section) => sum + section.courses.length, 0),
      creditHoursPassed: sections.reduce((sum, section) => sum + section.creditHoursPassed, 0),
    },
  };
};

module.exports = {
  getAcademicHistory,
  getTranscriptForYear,
  resolveStudentForViewer,
};
