// The semester a major takes a course in: the major-specific override when the
// curriculum sheet lists one, otherwise the course's recommended semester.
const semesterForMajor = (course, major) =>
  course.majorSemesters?.find((entry) => entry.major === major)?.semester ??
  course.recommendedSemester ??
  null;

module.exports = {
  semesterForMajor,
};
