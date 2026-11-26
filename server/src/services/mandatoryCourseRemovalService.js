const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const Course = require("../models/Course");
const Schedule = require("../models/Schedule");
const AcademicRecord = require("../models/AcademicRecord");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const CourseOffering = require("../models/CourseOffering");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { releaseEntrySeatCounts } = require("./advisingSlotCapacityService");
const { getMandatoryCourseCandidates } = require("./advisingStudentService");
const { compareAttempts, isPassingGrade } = require("./gpaService");
const { notifyCoordinatorsOnMandatoryCourseRemoval, notifyAffectedUsers } = require("./notificationService");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Requirement 64: the cases an Advisor may give for a new request. OTHER stays
// valid only for requests recorded before these cases were enforced.
const REMOVAL_REASON_TYPES = {
  MAKEUP_ELIGIBILITY: "Makeup eligibility",
  DEFERRAL_OVER_157_HOURS: "Deferral after more than 157 completed hours",
  RESTRICTED_PAIR_CONFLICT: "Restricted CS, Math or Physics pair",
};
const REASON_TYPE_LABELS = { ...REMOVAL_REASON_TYPES, OTHER: "Other" };
const DEFERRAL_COMPLETED_HOURS = 157;
const RESTRICTED_PAIR_COURSE_CODE = /^(CSEN|CSIS|MATH|PHYS[PT]?)\s/i;

const termKey = (record) => `${record.academicTerm.academicYear}|${record.academicTerm.season}`;
const toAttempt = (record) => ({
  academicYear: record.academicTerm.academicYear,
  season: record.academicTerm.season,
  attemptType: record.attemptType || "REGULAR",
});

// Requirement 64: a first makeup always follows a failed exam (F, not FA), and
// a second makeup is available only when one or two courses of that term are
// still failed after the first makeup, as the transcript rules require.
const makeupEligibilityProblem = (records, courseId) => {
  const attempts = records.filter((record) => record.status !== "CURRENT" && String(record.course._id) === courseId);
  const latest = attempts.reduce((a, b) => (compareAttempts(toAttempt(a), toAttempt(b)) >= 0 ? a : b));
  if (latest.status === "UNATTENDED" || latest.grade === "FA") return "An unattended (FA) course has no makeup.";
  const attemptType = latest.attemptType || "REGULAR";
  if (attemptType === "REGULAR") return "";
  if (attemptType === "SECOND_MAKEUP") return "The student has already taken both makeups for this course.";

  const gradesByCourse = new Map();
  for (const record of records) {
    if (record.status === "CURRENT" || termKey(record) !== termKey(latest)) continue;
    const key = String(record.course._id);
    gradesByCourse.set(key, { ...gradesByCourse.get(key), [record.attemptType || "REGULAR"]: record.grade });
  }
  const failedAfterFirstMakeup = [...gradesByCourse.values()].filter((grades) =>
    grades.REGULAR === "F" && (grades.FIRST_MAKEUP === undefined || grades.FIRST_MAKEUP === "F")).length;
  return failedAfterFirstMakeup >= 1 && failedAfterFirstMakeup <= 2 ? "" :
    `A second makeup is only available with one or two failed courses after the first makeup; the student has ${failedAfterFirstMakeup}.`;
};

// Each passed course counts once, with the hours recorded for it.
const completedCreditHours = (records) => {
  const hours = new Map();
  for (const record of records) {
    if (record.status === "CURRENT" || (record.status !== "COMPLETED" && !isPassingGrade(record.grade))) continue;
    hours.set(String(record.course._id), Number(record.creditHours ?? record.course.creditHours) || 0);
  }
  return [...hours.values()].reduce((total, value) => total + value, 0);
};

// Requirement 64: an active Advisor asks to remove one of an advising
// student's current mandatory courses. Each case is checked against what the
// transcript and catalogue can prove; the Coordinator judges the explanation.
const submitMandatoryCourseRemoval = async (viewer, studentId, input) => {
  if (viewer?.role !== "ADVISOR") throw httpError(403, "Only Advisors can request the removal of a mandatory course.");
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }
  const { courseId, reasonType, reason } = input || {};
  if (typeof courseId !== "string" || !OBJECT_ID_PATTERN.test(courseId) ||
      !Object.hasOwn(REMOVAL_REASON_TYPES, reasonType || "") || typeof reason !== "string" ||
      !reason.trim() || reason.trim().length > 2000) {
    throw httpError(400, "A mandatory course, one of the listed reasons and an explanation of 1 to 2000 characters are required.");
  }

  const staff = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!staff || staff.role !== "ADVISOR" || staff.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Advisor account is required.");
  }
  const advisor = await Advisor.findOne({ user: staff._id, advisingSystemStatus: "ACTIVE" }).select("_id").lean();
  if (!advisor) throw httpError(403, "You are not currently part of the advising system.");

  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .populate("user", "role accountStatus").lean();
  if (!student || student.user?.role !== "STUDENT") throw httpError(404, `No advising student with ID ${studentId} was found.`);
  if (student.enrollmentStatus !== "ACTIVE" || student.user.accountStatus !== "ACTIVE") {
    throw httpError(409, "Removal requests cannot be made for an inactive student.");
  }

  const [records, removals] = await Promise.all([
    AcademicRecord.find({ student: student._id })
      .populate("academicTerm", "academicYear season")
      .populate("course", "code name courseType creditHours offeringSeasons")
      .lean(),
    MandatoryCourseRemovalRequest.find({ student: student._id, status: { $in: ["APPROVED", "PENDING"] } })
      .sort({ decidedAt: 1, submittedAt: 1 }).lean(),
  ]);
  if (records.some((record) => !record.course || !record.academicTerm)) {
    throw httpError(409, "The academic history contains an invalid course or term reference and must be corrected before requesting a removal.");
  }
  const candidate = getMandatoryCourseCandidates(records, removals, null).candidates
    .find((course) => course.courseId === courseId.toLowerCase());
  if (!candidate) throw httpError(409, "This course is not currently mandatory for the student.");
  if (candidate.removalPending) {
    throw httpError(409, "A removal request for this course is already awaiting a Coordinator decision.");
  }

  // Requirements 61 and 64: a removal can be requested only for a mandatory
  // course offered in the current semester (published offering in its season).
  const term = await getCurrentActiveAcademicTerm();
  const offeringSeasons = records.find((record) => String(record.course._id) === candidate.courseId)?.course?.offeringSeasons || [];
  const offeredThisSemester = Boolean(term) && offeringSeasons.includes(term.season) &&
    Boolean(await CourseOffering.exists({ academicTerm: term._id, course: candidate.courseId, publicationStatus: "PUBLISHED" }));
  if (!offeredThisSemester) {
    throw httpError(409, "This course is not offered in this semester, so a removal cannot be requested now.");
  }

  let problem = "";
  if (reasonType === "MAKEUP_ELIGIBILITY") problem = makeupEligibilityProblem(records, candidate.courseId);
  if (reasonType === "DEFERRAL_OVER_157_HOURS") {
    const completed = completedCreditHours(records);
    if (completed <= DEFERRAL_COMPLETED_HOURS) {
      problem = `Deferral requires more than ${DEFERRAL_COMPLETED_HOURS} completed credit hours; the student has completed ${completed}.`;
    }
  }
  if (reasonType === "RESTRICTED_PAIR_CONFLICT" && !RESTRICTED_PAIR_COURSE_CODE.test(candidate.code)) {
    problem = "Restricted pairs apply only to CS, Math or Physics courses.";
  }
  if (problem) throw httpError(409, problem);

  const session = await mongoose.startSession();
  let request;
  try {
    await session.withTransaction(async () => {
      // Requirement 80: share the readiness action's student lock so a new
      // pending removal is ordered before or after its blocking-request check.
      // Removal requests retain their existing scope, regardless of draft status.
      const locked = await Student.updateOne({ _id: student._id, studentType: "ADVISING", enrollmentStatus: "ACTIVE" },
        { $inc: { __v: 1 } }, { session, timestamps: false, runValidators: true });
      if (locked.matchedCount !== 1) {
        throw httpError(409, "The student's advising data has changed. Reload before requesting a mandatory-course removal.");
      }
      const pending = await MandatoryCourseRemovalRequest.exists({ student: student._id,
        course: candidate.courseId, status: "PENDING" }).session(session);
      if (pending) throw httpError(409, "A removal request for this course is already awaiting a Coordinator decision.");
      [request] = await MandatoryCourseRemovalRequest.create([{
        student: student._id,
        advisor: advisor._id,
        course: candidate.courseId,
        reasonType,
        reason: reason.trim(),
        status: "PENDING",
        submittedAt: new Date(),
      }], { session });
    });

    // Requirement 120: Notify coordinators when a mandatory-course removal request requires action
    try {
      await notifyCoordinatorsOnMandatoryCourseRemoval({
        studentId: student.studentId,
        studentName: student.user?.fullName,
        courseCode: candidate.code,
        requestId: request._id,
      });
    } catch (notifErr) {
      console.error("Failed to notify coordinators on removal request:", notifErr);
    }
    try {
      await notifyAffectedUsers({ actorUserId: viewer.id, recipientUserIds: [student.user?._id || student.user],
        type: "MANDATORY_REMOVAL_REQUESTED", title: "Mandatory course removal requested",
        message: `Your advisor requested removal of ${candidate.code} from your mandatory courses.`,
        relatedEntity: { entityType: "MandatoryCourseRemovalRequest", entityId: request._id } });
    } catch (error) { console.error("Failed to announce mandatory removal request:", error); }
  } catch (error) {
    if (error?.code === 11000) {
      throw httpError(409, "A removal request for this course is already awaiting a Coordinator decision.");
    }
    throw error;
  } finally {
    await session.endSession();
  }
  return {
    requestId: String(request._id),
    studentId: student.studentId,
    course: { courseId: candidate.courseId, code: candidate.code, name: candidate.name },
    reasonType: request.reasonType,
    reasonTypeLabel: REASON_TYPE_LABELS[request.reasonType],
    reason: request.reason,
    status: request.status,
    submittedAt: request.submittedAt,
  };
};

// Requirements 65-67: every removal request, newest first, narrowed by a
// search on student ID, course code or Advisor name/GUC email, and by
// Advisor, status and submission date.
const listMandatoryCourseRemovalRequests = async (filters = {}) => {
  const query = {};
  if (filters.status) query.status = filters.status;
  if (filters.advisor) query.advisor = filters.advisor;
  if (filters.submittedFrom || filters.submittedTo) {
    query.submittedAt = {
      ...(filters.submittedFrom ? { $gte: new Date(filters.submittedFrom) } : {}),
      ...(filters.submittedTo ? { $lte: new Date(filters.submittedTo) } : {}),
    };
  }
  const search = typeof filters.search === "string" ? filters.search.trim() : "";
  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    // Course codes are matched with or without the space, e.g. "CSEN701".
    const codeExpression = new RegExp(search.replace(/\s+/g, "").split("").map(escapeRegex).join("\\s*"), "i");
    const [studentIds, courseIds, advisorUserIds] = await Promise.all([
      Student.find({ studentId: expression }).distinct("_id"),
      Course.find({ code: codeExpression }).distinct("_id"),
      User.find({ role: "ADVISOR", $or: [{ fullName: expression }, { email: expression }] }).distinct("_id"),
    ]);
    const advisorIds = advisorUserIds.length ? await Advisor.find({ user: { $in: advisorUserIds } }).distinct("_id") : [];
    query.$or = [{ student: { $in: studentIds } }, { course: { $in: courseIds } }, { advisor: { $in: advisorIds } }];
  }

  const [rows, requestAdvisorIds, activeAdvisorIds, total] = await Promise.all([
    MandatoryCourseRemovalRequest.find(query)
      .sort({ submittedAt: -1, _id: -1 })
      .populate({ path: "student", select: "studentId user", populate: { path: "user", select: "fullName" } })
      .populate({ path: "course", select: "code name" })
      .populate({ path: "advisor", select: "user", populate: { path: "user", select: "fullName email" } })
      .populate({ path: "decidedBy", select: "fullName" })
      .lean(),
    MandatoryCourseRemovalRequest.distinct("advisor"),
    Advisor.find({ advisingSystemStatus: "ACTIVE" }).distinct("_id"),
    MandatoryCourseRemovalRequest.estimatedDocumentCount(),
  ]);
  // The Advisor filter lists every active Advisor plus anyone who submitted a
  // request, so every listed request can be filtered by its Advisor.
  const advisorOptions = await Advisor.find({ _id: { $in: [...requestAdvisorIds, ...activeAdvisorIds] } })
    .populate("user", "fullName email").lean();

  return {
    total,
    requests: rows.map((request) => ({
      id: String(request._id),
      student: request.student ? {
        studentId: request.student.studentId,
        fullName: request.student.user?.fullName || "Unknown student",
      } : null,
      course: request.course ? { code: request.course.code, name: request.course.name } : null,
      advisor: request.advisor ? {
        id: String(request.advisor._id),
        fullName: request.advisor.user?.fullName || "Unknown Advisor",
        email: request.advisor.user?.email || "",
      } : null,
      reasonType: request.reasonType,
      reasonTypeLabel: REASON_TYPE_LABELS[request.reasonType] || request.reasonType,
      reason: request.reason,
      status: request.status,
      responseNote: request.responseNote || "",
      submittedAt: request.submittedAt || request.createdAt,
      decidedAt: request.decidedAt || null,
      decidedBy: request.decidedBy?.fullName || null,
    })),
    filterOptions: {
      advisors: advisorOptions
        .filter((advisor) => advisor.user)
        .map((advisor) => ({ id: String(advisor._id), fullName: advisor.user.fullName, email: advisor.user.email }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      reasonTypes: Object.entries(REASON_TYPE_LABELS).map(([value, label]) => ({ value, label })),
    },
  };
};

// Requirement 68: one request opened from the list, with what the Coordinator
// needs to judge it: the student, the course's attempts, whether it is still
// mandatory, and the unprocessed drafts an approval would change (the same
// drafts requirement 69 updates).
const getMandatoryCourseRemovalRequest = async (requestId) => {
  if (typeof requestId !== "string" || !OBJECT_ID_PATTERN.test(requestId)) {
    throw httpError(400, "A valid removal request identifier is required.");
  }
  const request = await MandatoryCourseRemovalRequest.findById(requestId)
    .populate({ path: "student", select: "studentId user major currentSemester enrollmentStatus studentType",
      populate: { path: "user", select: "fullName email accountStatus" } })
    .populate({ path: "course", select: "code name creditHours" })
    .populate({ path: "advisor", select: "user advisingSystemStatus", populate: { path: "user", select: "fullName email" } })
    .populate({ path: "decidedBy", select: "fullName" })
    .lean();
  if (!request) throw httpError(404, "Mandatory-course removal request not found.");

  const { student, course } = request;
  let attempts = [];
  let currentlyMandatory = false;
  let affectedDrafts = [];
  if (student && course) {
    const [records, removals, schedules] = await Promise.all([
      AcademicRecord.find({ student: student._id })
        .populate("academicTerm", "academicYear season")
        .populate("course", "code name courseType creditHours offeringSeasons")
        .lean(),
      MandatoryCourseRemovalRequest.find({ student: student._id, status: { $in: ["APPROVED", "PENDING"] } })
        .sort({ decidedAt: 1, submittedAt: 1 }).lean(),
      Schedule.find({ student: student._id, scheduleType: "ADVISING", status: { $ne: "PROCESSED" }, "entries.course": course._id })
        .populate("academicTerm", "academicYear season").select("academicTerm status version").lean(),
    ]);
    attempts = records
      .filter((record) => record.course && record.academicTerm && String(record.course._id) === String(course._id))
      .sort((a, b) => compareAttempts(toAttempt(a), toAttempt(b)))
      .map((record) => ({
        academicYear: record.academicTerm.academicYear,
        season: record.academicTerm.season,
        attemptType: record.attemptType || "REGULAR",
        status: record.status,
        grade: record.grade || null,
      }));
    const validRecords = records.filter((record) => record.course && record.academicTerm);
    currentlyMandatory = getMandatoryCourseCandidates(validRecords, removals, null).candidates
      .some((candidate) => candidate.courseId === String(course._id));
    affectedDrafts = schedules.map((schedule) => ({
      scheduleId: String(schedule._id),
      academicTerm: schedule.academicTerm ? {
        academicYear: schedule.academicTerm.academicYear,
        season: schedule.academicTerm.season,
      } : null,
      status: schedule.status,
    }));
  }

  return {
    id: String(request._id),
    status: request.status,
    reasonType: request.reasonType,
    reasonTypeLabel: REASON_TYPE_LABELS[request.reasonType] || request.reasonType,
    reason: request.reason,
    submittedAt: request.submittedAt || request.createdAt,
    decision: request.status === "PENDING" ? null : {
      responseNote: request.responseNote || "",
      decidedAt: request.decidedAt || null,
      decidedBy: request.decidedBy?.fullName || null,
    },
    student: student ? {
      studentId: student.studentId,
      fullName: student.user?.fullName || "Unknown student",
      email: student.user?.email || "",
      studentType: student.studentType,
      major: student.major || null,
      currentSemester: student.currentSemester ?? null,
      active: student.enrollmentStatus === "ACTIVE" && student.user?.accountStatus === "ACTIVE",
    } : null,
    course: course ? { courseId: String(course._id), code: course.code, name: course.name, creditHours: course.creditHours } : null,
    advisor: request.advisor ? {
      fullName: request.advisor.user?.fullName || "Unknown Advisor",
      email: request.advisor.user?.email || "",
      inAdvisingSystem: request.advisor.advisingSystemStatus === "ACTIVE",
    } : null,
    attempts,
    currentlyMandatory,
    affectedDrafts,
  };
};

// Requirement 69: decide a pending removal and update its unprocessed drafts
// atomically. A transaction retry rechecks the request's status, so a second
// decision cannot overwrite the first or partially remove the course.
const decideMandatoryCourseRemoval = async (viewer, requestId, decision) => {
  if (viewer?.role !== "COORDINATOR") {
    throw httpError(403, "Only Coordinators can decide mandatory-course removal requests.");
  }
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid removal request identifier is required.");
  }
  const { status, responseNote } = decision || {};
  if (!["APPROVED", "REJECTED"].includes(status) || typeof responseNote !== "string" ||
      !responseNote.trim() || responseNote.trim().length > 2000) {
    throw httpError(400, "An approval or rejection and a response note of 1 to 2000 characters are required.");
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const coordinator = await User.findById(viewer.id)
        .select("role accountStatus").session(session).lean();
      if (!coordinator || coordinator.role !== "COORDINATOR" || coordinator.accountStatus !== "ACTIVE") {
        throw httpError(403, "An active Coordinator account is required.");
      }

      const request = await MandatoryCourseRemovalRequest.findById(requestId).session(session);
      if (!request) throw httpError(404, "Mandatory-course removal request not found.");
      if (request.status !== "PENDING") {
        throw httpError(409, "This request has already been decided. Reload the student's details.");
      }

      if (status === "APPROVED") {
        // Share a write lock with mandatory-course additions, including when
        // the course is not in any draft yet. Otherwise an addition based on a
        // pending request could commit after this approval and restore it.
        // The internal version is not a profile edit or a workflow timestamp.
        await Student.updateOne(
          { _id: request.student, studentType: "ADVISING" },
          { $inc: { __v: 1 } },
          { session, runValidators: true, timestamps: false }
        );
      }

      const student = await Student.findById(request.student)
        .populate("user", "role").session(session).lean();
      const course = await Course.findById(request.course).select("code name").session(session).lean();
      const advisor = await Advisor.findById(request.advisor)
        .populate("user", "role").session(session).lean();
      if (!student || student.studentType !== "ADVISING" || student.user?.role !== "STUDENT" ||
          !course || !advisor || advisor.user?.role !== "ADVISOR") {
        throw httpError(409, "The request has an invalid student, course or Advisor reference and must be corrected before a decision.");
      }

      let updatedSchedules = 0;
      if (status === "APPROVED") {
        // Removal requests currently apply to the student/course rather than a
        // term. Preserve that existing scope and leave processed/standard
        // schedules, academic records, approvals and payments untouched.
        const schedules = await Schedule.find({
          student: student._id,
          scheduleType: "ADVISING",
          status: { $ne: "PROCESSED" },
          "entries.course": request.course,
        }).session(session);

        for (const schedule of schedules) {
          const removedEntries = schedule.entries.filter((entry) => String(entry.course) === String(request.course));
          await releaseEntrySeatCounts({ entries: removedEntries, major: student.major, session });
          schedule.entries = schedule.entries.filter((entry) => String(entry.course) !== String(request.course));
          schedule.registeredCreditHours = schedule.entries.reduce((total, entry) => total + entry.creditHours, 0);
          schedule.status = "DRAFT";
          schedule.readyForStudentReviewAt = undefined;
          schedule.version = (schedule.version || 1) + 1;
          schedule.lastUpdatedBy = coordinator._id;
          await schedule.save({ session });
          updatedSchedules += 1;
        }
      }

      request.status = status;
      request.responseNote = responseNote.trim();
      request.decidedAt = new Date();
      request.decidedBy = coordinator._id;
      await request.save({ session });
      result = {
        requestId: String(request._id),
        studentId: student.studentId,
        course: { code: course.code, name: course.name },
        status: request.status,
        responseNote: request.responseNote,
        decidedAt: request.decidedAt,
        updatedSchedules,
      };
    });
  } finally {
    await session.endSession();
  }
  try {
    const request = await MandatoryCourseRemovalRequest.findById(requestId).select("student advisor").lean();
    const [student, advisor] = request ? await Promise.all([
      Student.findById(request.student).select("user").lean(),
      Advisor.findById(request.advisor).select("user").lean(),
    ]) : [null, null];
    await notifyAffectedUsers({ actorUserId: viewer.id,
      recipientUserIds: [student?.user, advisor?.user],
      type: "MANDATORY_REMOVAL_DECIDED", title: "Mandatory course removal decision",
      message: `The request to remove ${result.course.code} for student ${result.studentId} was ${result.status.toLowerCase()}. ${result.responseNote}`,
      relatedEntity: { entityType: "MandatoryCourseRemovalRequest", entityId: requestId } });
  } catch (error) { console.error("Failed to announce mandatory removal decision:", error); }
  return result;
};

module.exports = {
  REMOVAL_REASON_TYPES,
  submitMandatoryCourseRemoval,
  listMandatoryCourseRemovalRequests,
  getMandatoryCourseRemovalRequest,
  decideMandatoryCourseRemoval,
};
