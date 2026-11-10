const AcademicRecord = require("../models/AcademicRecord");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const { compareAttempts, isPassingGrade } = require("./gpaService");
const { buildCurriculumWarnings } = require("./courseOfferingService");
const { bachelorProjectTakenInTerm, bachelorCompanionCategory } = require("./bachelorProjectService");

const withSession = (query, session) => session ? query.session(session) : query;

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

  const inCurrentRegistration = new Set(
    records.filter((record) => record.status === "CURRENT" && record.course).map((record) => String(record.course._id))
  );
  const removalByCourse = new Map(removals.map((removal) => [String(removal.course), removal]));

  const toAttempt = (record) => ({
    academicYear: record.academicTerm.academicYear,
    season: record.academicTerm.season,
    attemptType: record.attemptType,
  });

  const candidates = [];
  const removed = [];

  for (const [key, attempts] of attemptsByCourse) {
    if (attempts.some((record) => record.status === "COMPLETED" || isPassingGrade(record.grade))) continue;
    const unsuccessful = attempts.filter((record) => record.status === "FAILED" || record.status === "UNATTENDED");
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

// Requirements 63 and 83: the published offering through which a mandatory
// course can be repeated in the selected term. The prerequisites were met when
// the course was first taken, so only the offering's faculty, major and cohort
// decide, for both mandatory selection and repeated-course extra hours.
const mandatoryCourseOffering = ({ student, offerings }, candidate) => {
  const offering = (offerings || []).find((item) => item.course && String(item.course._id) === candidate.courseId);
  if (!offering?.instructors?.length || !offering.groups?.length) return null;
  const { course } = offering;
  if (course.faculty !== student.faculty || (course.majors?.length && !course.majors.includes(student.major)) ||
      !(offering.eligibleGroups || []).some((group) =>
        group.major === student.major && group.semester <= student.currentSemester)) return null;
  return offering;
};

// Requirement 63: every mandatory candidate, whether it is in the draft and,
// when it cannot be selected for the selected term, why. Only selectable
// courses have to be chosen before other courses.
const buildMandatoryCourseSelection = (context) => {
  const inDraft = new Set((context.schedule?.entries || []).map((entry) => String(entry.course)));
  const takenWithProject = bachelorProjectTakenInTerm(context.schedule, context.term);
  return getMandatoryCourseCandidates(context.records, context.removals, context.term).candidates.map((candidate) => {
    const offering = mandatoryCourseOffering(context, candidate);
    let unavailableReason = "";
    if (candidate.inCurrentRegistration) unavailableReason = "Already being repeated in the current registration.";
    else if (!offering || buildCurriculumWarnings(offering.course, offering.groups, offering.eligibleGroups).length) {
      unavailableReason = "No published offering for the student's major in this term.";
    } else if (takenWithProject && !bachelorCompanionCategory(offering.course)) {
      unavailableReason = "Only core and humanities courses can be taken with the bachelor project.";
    }
    return {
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
    };
  });
};

// Requirements 31-33, 61 and 72: one current academic classification for
// advising labels and edits. Stored entry flags are not an exemption or a
// mandatory designation; standard schedule semantics remain unchanged.
const loadMandatoryCourseRecords = async (studentId, session = null) => {
  const [records, removals] = await Promise.all([
    withSession(AcademicRecord.find({ student: studentId })
      .populate("academicTerm", "academicYear season")
      .populate("course", "code name courseType creditHours offeringSeasons"), session).lean(),
    withSession(MandatoryCourseRemovalRequest.find({ student: studentId,
      status: { $in: ["APPROVED", "PENDING"] } }).sort({ decidedAt: 1, submittedAt: 1 }), session).lean(),
  ]);
  return { records, removals };
};

const getScheduleMandatoryCourseIds = async (schedule, session = null) => {
  if (schedule.scheduleType !== "ADVISING" || !schedule.entries?.length) return null;
  const { records, removals } = await loadMandatoryCourseRecords(schedule.student?._id || schedule.student, session);
  return new Set(getMandatoryCourseCandidates(records, removals, null).candidates.map((course) => course.courseId));
};

// Requirements 80 and 81: missing required courses block sharing and final
// processing alike. An unfinished draft may retain unselected candidates;
// courses not offered this season or already being repeated are not forced in.
const findMissingMandatoryCourseIssues = (context) => {
  const mandatoryCourses = buildMandatoryCourseSelection(context);
  const requiredIds = new Set(getMandatoryCourseCandidates(context.records, context.removals, context.term)
    .candidates.filter((course) => course.offeredThisTerm && !course.inCurrentRegistration)
    .map((course) => course.courseId));
  return mandatoryCourses.filter((course) => (course.selectable || requiredIds.has(course.courseId)) && !course.inDraft)
    .map((course) => ({ type: "MANDATORY_COURSE_MISSING",
      message: `${course.code}: the mandatory course must be included before student review or processing.` }));
};

module.exports = {
  getMandatoryCourseCandidates,
  mandatoryCourseOffering,
  buildMandatoryCourseSelection,
  loadMandatoryCourseRecords,
  getScheduleMandatoryCourseIds,
  findMissingMandatoryCourseIssues,
};

