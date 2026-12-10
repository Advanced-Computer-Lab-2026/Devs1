const { compareAttempts } = require("./gpaService");
const { semesterForMajor } = require("./curriculumService");

// Shared by the academic-history page (requirement 54) and the Demand Oracle, so both
// apply the same "what is still remaining" rules. Pure: it reads only its arguments.

const toTermSummary = (term) => ({
  id: String(term._id),
  academicYear: term.academicYear,
  season: term.season,
});

const attemptOf = (record) => ({
  courseKey: String(record.course._id),
  grade: record.grade,
  creditHours: record.creditHours,
  academicYear: record.academicTerm.academicYear,
  season: record.academicTerm.season,
  attemptType: record.attemptType,
});

// `records` must have `course` (with `_id`) and `academicTerm` (with `academicYear`,
// `season`, `_id`) resolved. `curriculum` is the major's courses, each with
// `prerequisites` resolved to objects that have `_id`, `code` and `name`.
const computeRemainingCourses = ({ curriculum, records, major }) => {
  const completedRecords = records.filter((record) => record.status === "COMPLETED");
  const currentRecords = records.filter((record) => record.status === "CURRENT");

  const passedCourseIds = new Set(completedRecords.map((record) => String(record.course._id)));
  const currentCourseIds = new Set(currentRecords.map((record) => String(record.course._id)));

  // The most recent failed or unattended attempt of a course that has not since
  // been passed explains why it is still remaining.
  const latestUnsuccessful = new Map();
  for (const record of records) {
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
        recommendedSemester: semesterForMajor(course, major),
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

  return { completedRecords, currentRecords, passedCourseIds, currentCourseIds, remainingCourses };
};

module.exports = { computeRemainingCourses, toTermSummary, attemptOf };
