// Demand Oracle: loads everything the forecast needs with a few bulk, read-only
// queries (no per-student queries, nothing written) and returns plain objects.

const AcademicTerm = require("../../models/AcademicTerm");
const AcademicRecord = require("../../models/AcademicRecord");
const Course = require("../../models/Course");
const CourseOffering = require("../../models/CourseOffering");
const GraduationPlan = require("../../models/GraduationPlan");
const MandatoryCourseRemovalRequest = require("../../models/MandatoryCourseRemovalRequest");
const Student = require("../../models/Student");
const { getCurrentActiveAcademicTerm } = require("../academicTermService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const termFields = "academicYear season termStartDate";

// The current term follows the app-wide rule (getCurrentActiveAcademicTerm: the term in
// session, otherwise the nearest upcoming one), because that is the term students'
// CURRENT records and schedules belong to. Between terms this is the upcoming term,
// exactly as on the rest of the site. The target is the first term that starts after
// it (decision 1).
const resolveTerms = async (referenceDate) => {
  const current = await getCurrentActiveAcademicTerm(referenceDate);
  if (!current) throw httpError(404, "No academic term has been set up yet.");
  const target = await AcademicTerm.findOne({ termStartDate: { $gt: current.termStartDate } })
    .sort({ termStartDate: 1 })
    .select(termFields)
    .lean();
  const label = `${current.season.charAt(0)}${current.season.slice(1).toLowerCase()} ${current.academicYear}`;
  if (!target) throw httpError(404, `No academic term after ${label} has been set up yet.`);
  return {
    currentTerm: { _id: current._id, academicYear: current.academicYear, season: current.season },
    targetTerm: target,
  };
};

const loadForecastDataset = async ({ referenceDate = new Date() } = {}) => {
  const { currentTerm, targetTerm } = await resolveTerms(referenceDate);

  const [terms, courses, students, records, plans, approvedRemovals, offerings] = await Promise.all([
    AcademicTerm.find().select("academicYear season").lean(),
    Course.find()
      .select("code name courseType majors recommendedSemester majorSemesters offeringSeasons lectureHours tutorialHours labHours prerequisites")
      .populate("prerequisites", "code name")
      .lean(),
    Student.find({ enrollmentStatus: "ACTIVE" })
      .select("studentId studentType major currentSemester user")
      .populate("user", "fullName")
      .lean(),
    AcademicRecord.find().select("student course academicTerm status grade creditHours attemptType").lean(),
    GraduationPlan.find({ status: { $in: ["SUBMITTED", "ACCEPTED", "EXIT_EXAM_APPROVED"] } })
      .select("student status terms")
      .lean(),
    MandatoryCourseRemovalRequest.find({ status: "APPROVED" }).select("student course").lean(),
    CourseOffering.find({ academicTerm: targetTerm._id }).select("course publicationStatus groups.type groups.maximumCapacity").lean(),
  ]);

  const termById = new Map(terms.map((term) => [String(term._id), term]));

  return {
    currentTerm,
    targetTerm: { _id: targetTerm._id, academicYear: targetTerm.academicYear, season: targetTerm.season },
    courses,
    students: students.map((student) => ({
      _id: student._id,
      studentId: student.studentId,
      fullName: student.user?.fullName || "",
      studentType: student.studentType,
      major: student.major,
      currentSemester: student.currentSemester,
    })),
    // Each record carries its term's year and season so it can be ordered academically.
    records: records
      .map((record) => ({ ...record, academicTerm: termById.get(String(record.academicTerm)) }))
      .filter((record) => record.academicTerm),
    plans,
    approvedRemovals,
    offerings,
  };
};

// Step 2 (backtest): every term, every student (any status, since students who left
// still studied in past terms) and every record. Read-only, bulk queries.
const loadBacktestDataset = async ({ referenceDate = new Date() } = {}) => {
  const current = await getCurrentActiveAcademicTerm(referenceDate);
  if (!current) throw httpError(404, "No academic term has been set up yet.");

  const [terms, courses, students, records] = await Promise.all([
    AcademicTerm.find().select("academicYear season").lean(),
    Course.find()
      .select("code name courseType majors recommendedSemester majorSemesters offeringSeasons lectureHours tutorialHours labHours prerequisites")
      .populate("prerequisites", "code name")
      .lean(),
    Student.find().select("studentId studentType major currentSemester").lean(),
    AcademicRecord.find().select("student course academicTerm status grade creditHours attemptType").lean(),
  ]);
  const termById = new Map(terms.map((term) => [String(term._id), term]));

  return {
    currentTerm: { _id: current._id, academicYear: current.academicYear, season: current.season },
    terms,
    courses,
    students: students.map((student) => ({
      _id: student._id,
      studentId: student.studentId,
      fullName: "",
      studentType: student.studentType,
      major: student.major,
      currentSemester: student.currentSemester,
    })),
    records: records
      .map((record) => ({ ...record, academicTerm: termById.get(String(record.academicTerm)) }))
      .filter((record) => record.academicTerm),
  };
};

module.exports = { loadForecastDataset, loadBacktestDataset, resolveTerms };
