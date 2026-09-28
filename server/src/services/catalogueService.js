const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");

// The search term is user input, so it is escaped before being used as a regex.
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const listCatalogueCourses = async (filters = {}) => {
  const query = {};

  if (filters.major) query.majors = filters.major;
  if (filters.courseType) query.courseType = filters.courseType;
  if (filters.semester) query.recommendedSemester = filters.semester;

  if (filters.search) {
    const pattern = new RegExp(escapeRegExp(filters.search), "i");
    query.$or = [{ code: pattern }, { name: pattern }];
  }

  const courses = await Course.find(query)
    .select(
      "code name creditHours courseType faculty majors recommendedSemester offeringSeasons lectureHours tutorialHours labHours"
    )
    .sort({ code: 1 })
    .lean();

  return courses.map((course) => ({
    id: String(course._id),
    code: course.code,
    name: course.name,
    creditHours: course.creditHours,
    courseType: course.courseType,
    faculty: course.faculty,
    majors: course.majors,
    recommendedSemester: course.recommendedSemester,
    offeringSeasons: course.offeringSeasons,
    lectureHours: course.lectureHours,
    tutorialHours: course.tutorialHours,
    labHours: course.labHours,
  }));
};

const listAcademicTerms = async (filters = {}) => {
  const query = {};

  if (filters.season) query.season = filters.season;
  if (filters.academicYear) query.academicYear = filters.academicYear;

  const terms = await AcademicTerm.find(query)
    .select(
      "academicYear season termStartDate termEndDate registrationStartDate registrationEndDate"
    )
    .sort({ academicYear: -1, season: 1 })
    .lean();

  return terms.map((term) => ({
    id: String(term._id),
    academicYear: term.academicYear,
    season: term.season,
    label: `${term.academicYear} ${term.season}`,
    termStartDate: term.termStartDate,
    termEndDate: term.termEndDate,
    registrationStartDate: term.registrationStartDate,
    registrationEndDate: term.registrationEndDate,
  }));
};

module.exports = {
  listCatalogueCourses,
  listAcademicTerms,
};
