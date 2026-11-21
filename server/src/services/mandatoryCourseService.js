const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const Student = require("../models/Student");
const { compareAttempts, isPassingGrade } = require("./gpaService");
const { buildCurriculumWarnings } = require("./courseOfferingService");
const { bachelorProjectTakenInTerm, bachelorCompanionCategory } = require("./bachelorProjectService");

const withSession = (query, session) => (session ? query.session(session) : query);
const SEASON_LABELS = { WINTER: "Winter", SPRING: "Spring", SUMMER: "Summer" };

// Requirement 61: failed and unattended courses that have not been passed since
// are mandatory-course candidates, listed once per course with every reason that
// applies. An approved removal takes a course off the mandatory list.
const getMandatoryCourseCandidates = (records, removals, term) => {
  const attemptsByCourse = new Map();
  for (const record of records) {
    if (!record.course || !record.academicTerm || record.status === "CURRENT") continue;
    const key = String(record.course._id);
    if (!attemptsByCourse.has(key)) attemptsByCourse.set(key, []);
    attemptsByCourse.get(key).push(record);
  }

  const currentTermId = term?._id ? String(term._id) : null;
  const inCurrentRegistration = new Set(
    records.filter((record) => record.status === "CURRENT" && record.course && currentTermId &&
      String(record.academicTerm?._id || record.academicTerm) === currentTermId)
      .map((record) => String(record.course._id))
  );
  const removalByCourse = new Map(removals.map((removal) => [String(removal.course), removal]));

  const toAttempt = (record) => ({
    academicYear: record.academicTerm.academicYear,
    season: record.academicTerm.season,
    attemptType: record.attemptType,
  });
  const isPreviousTermAttempt = (record) => !term?.academicYear || !term?.season ||
    compareAttempts({
      academicYear: record.academicTerm.academicYear,
      season: record.academicTerm.season,
      attemptType: "REGULAR",
    }, {
      academicYear: term.academicYear,
      season: term.season,
      attemptType: "REGULAR",
    }) < 0;

  const candidates = [];
  const removed = [];

  for (const [key, attempts] of attemptsByCourse) {
    if (attempts.some((record) => record.status === "COMPLETED" || isPassingGrade(record.grade))) continue;
    const unsuccessful = attempts.filter((record) =>
      (record.status === "FAILED" || record.status === "UNATTENDED") && isPreviousTermAttempt(record)
    );
    if (unsuccessful.length === 0) continue;

    const latest = unsuccessful.reduce((a, b) => (compareAttempts(toAttempt(a), toAttempt(b)) >= 0 ? a : b));
    const { course } = latest;
    const removal = removalByCourse.get(key);
    const entry = {
      courseId: key,
      code: course.code,
      name: course.name,
      courseType: course.courseType,
      creditHours: course.creditHours,
      reasons: ["FAILED", "UNATTENDED"].filter((status) => unsuccessful.some((record) => record.status === status)),
      lastAttempt: {
        term: { academicYear: latest.academicTerm.academicYear, season: latest.academicTerm.season },
        grade: latest.grade || null,
        status: latest.status,
      },
      offeredThisTerm: Boolean(term && (course.offeringSeasons || []).includes(term.season)),
      inCurrentRegistration: inCurrentRegistration.has(key),
      removalPending: removal?.status === "PENDING",
    };

    if (removal?.status === "APPROVED") {
      removed.push({ ...entry, removalDecidedAt: removal.decidedAt || removal.updatedAt, removalNote: removal.responseNote || "" });
    } else {
      candidates.push(entry);
    }
  }

  const byCode = (a, b) => a.code.localeCompare(b.code);
  return { candidates: candidates.sort(byCode), removedByApproval: removed.sort(byCode) };
};

// A course's first digit must have the same odd/even parity as the student's
// current semester (for example, semester 7 accepts CSEN 701, not CSEN 702).
const courseCodeMatchesSemesterParity = (courseCode, semester) => {
  const firstDigit = String(courseCode || "").match(/\d/)?.[0];
  return Number.isInteger(semester) && firstDigit !== undefined && Number(firstDigit) % 2 === semester % 2;
};

// Requirements 63 and 83: the published offering through which a mandatory
// course can be repeated in the selected term. The prerequisites were met when
// the course was first taken, so the course's offering season, the offering's
// faculty, major, cohort and course-code semester parity decide mandatory and
// repeated-course eligibility. A published offering in a season the course is
// not offered in does not make the course required.
const mandatoryCourseOffering = ({ student, term, offerings }, candidate) => {
  const offering = (offerings || []).find((item) => item.course && String(item.course._id) === candidate.courseId);
  if (!offering?.instructors?.length || !offering.groups?.length) return null;
  const { course } = offering;
  if (!term || !(course.offeringSeasons || []).includes(term.season)) return null;
  if (course.faculty !== student.faculty || (course.majors?.length && !course.majors.includes(student.major)) ||
      !courseCodeMatchesSemesterParity(course.code, student.currentSemester) ||
      !(offering.eligibleGroups || []).some((group) =>
        group.major === student.major && group.semester <= student.currentSemester)) return null;
  return offering;
};

// Requirement 63: only show failed or unattended courses that have a published
// offering in the selected term. `selectable` is the single "required in this
// term" rule shared by the list, draft labels, schedule badges and removal.
const buildMandatoryCourseSelection = (context) => {
  const inDraft = new Set((context.schedule?.entries || []).map((entry) => String(entry.course)));
  const takenWithProject = bachelorProjectTakenInTerm(context.schedule, context.term);
  return getMandatoryCourseCandidates(context.records, context.removals, context.term).candidates.flatMap((candidate) => {
    const publishedOffering = (context.offerings || []).find((item) => item.course && String(item.course._id) === candidate.courseId);
    if (!publishedOffering?.course) return [];
    const offering = mandatoryCourseOffering(context, candidate);
    let unavailableReason = "";
    if (candidate.inCurrentRegistration) unavailableReason = "Already being repeated in the current registration.";
    else if (publishedOffering?.course && !courseCodeMatchesSemesterParity(publishedOffering.course.code, context.student.currentSemester)) {
      const parity = context.student.currentSemester % 2 === 1 ? "odd" : "even";
      unavailableReason = `Course code does not match semester ${context.student.currentSemester}; its first digit must be ${parity}.`;
    }
    else if (!candidate.offeredThisTerm) {
      unavailableReason = `Not offered in the ${SEASON_LABELS[context.term?.season] || "selected"} term.`;
    }
    else if (!offering || buildCurriculumWarnings(offering.course, offering.groups, offering.eligibleGroups).length) {
      unavailableReason = "No published offering for the student's major in this term.";
    } else if (takenWithProject && !bachelorCompanionCategory(offering.course)) {
      unavailableReason = "Only core and humanities courses can be taken with the bachelor project.";
    }
    return [{
      courseId: candidate.courseId,
      courseOfferingId: unavailableReason ? null : String(offering._id),
      code: candidate.code,
      name: candidate.name,
      courseType: candidate.courseType,
      creditHours: unavailableReason ? candidate.creditHours : offering.course.creditHours,
      reasons: candidate.reasons,
      removalPending: candidate.removalPending,
      inDraft: inDraft.has(candidate.courseId),
      selectable: !unavailableReason,
      unavailableReason,
    }];
  });
};

// Requirements 31-33, 61, 63 and 72: the courses that are mandatory for the
// student in the context's term. A stored Schedule.entries[].isMandatory flag
// is a historical marker, not the authority, so it is never consulted here.
const getRequiredMandatoryCourseIds = (context) => new Set(buildMandatoryCourseSelection(context)
  .filter((course) => course.selectable).map((course) => course.courseId));

const loadMandatoryCourseRecords = async (studentId, session = null) => {
  const [records, removals] = await Promise.all([
    withSession(AcademicRecord.find({ student: studentId })
      .populate("academicTerm", "academicYear season")
      .populate("course", "code name courseType creditHours offeringSeasons"), session).lean(),
    withSession(MandatoryCourseRemovalRequest.find({ student: studentId, status: { $in: ["APPROVED", "PENDING"] } })
      .sort({ decidedAt: 1, submittedAt: 1 }), session).lean(),
  ]);
  return { records, removals };
};

// Published offerings of the given candidate courses in the term, with the
// populated course the shared offering rule needs.
const loadCandidateOfferings = (termId, courseIds, session = null) => (courseIds.length
  ? withSession(CourseOffering.find({ academicTerm: termId, publicationStatus: "PUBLISHED", course: { $in: courseIds } })
    .populate("course"), session).lean()
  : Promise.resolve([]));

// Requirements 31-33: advising schedule badges follow the same rule as the
// advising course panel for the schedule's own term. Standard schedules keep
// their stored semantics, so null tells the caller to use the stored flag.
const getScheduleMandatoryCourseIds = async (schedule, session = null) => {
  if (schedule?.scheduleType !== "ADVISING") return null;
  if (!schedule.entries?.length) return new Set();
  const [student, term] = await Promise.all([
    withSession(Student.findById(schedule.student?._id || schedule.student), session).lean(),
    withSession(AcademicTerm.findById(schedule.academicTerm?._id || schedule.academicTerm), session).lean(),
  ]);
  if (!student || !term) return new Set();
  const { records, removals } = await loadMandatoryCourseRecords(student._id, session);
  const candidateIds = getMandatoryCourseCandidates(records, removals, term).candidates.map((course) => course.courseId);
  if (!candidateIds.length) return new Set();
  const offerings = await loadCandidateOfferings(term._id, candidateIds, session);
  return getRequiredMandatoryCourseIds({ student, term, records, removals, offerings, schedule });
};

module.exports = {
  getMandatoryCourseCandidates,
  courseCodeMatchesSemesterParity,
  mandatoryCourseOffering,
  buildMandatoryCourseSelection,
  getRequiredMandatoryCourseIds,
  loadMandatoryCourseRecords,
  loadCandidateOfferings,
  getScheduleMandatoryCourseIds,
};
