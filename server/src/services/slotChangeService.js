const mongoose = require("mongoose");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const { mapOfferingGroup } = require("./courseOfferingService");
const {
  notifyAdvisorOnSlotChangeSubmission,
  notifyAdvisorOnSlotChangeWithdrawal,
  notifyStudentOnSlotChangeDecision,
  notifyAffectedUsers,
} = require("./notificationService");

const announceSlotDecisionToAdvisor = async (viewer, request) => {
  try {
    const assignment = await AdvisorAssignment.findOne({ student: request.student, status: "ACTIVE" }).select("advisor").lean();
    const advisor = assignment ? await Advisor.findById(assignment.advisor).select("user").lean() : null;
    await notifyAffectedUsers({ actorUserId: viewer.id, recipientUserIds: [advisor?.user],
      type: "SLOT_CHANGE_DECIDED_ADVISOR", title: "Slot-change request decided",
      message: `A slot-change request for your assigned student was ${request.status.toLowerCase()}.`,
      relatedEntity: { entityType: "SlotChangeRequest", entityId: request._id } });
  } catch (error) { console.error("Failed to announce slot-change decision to advisor:", error); }
};
const { verifyAdvisingDeadline } = require("./deadlineService");

class SlotChangeError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.name = "SlotChangeError";
    this.status = status;
    if (code) this.code = code;
  }
}

const COMPONENT_FIELDS = {
  LECTURE: "lectureGroupNumber",
  TUTORIAL: "tutorialGroupNumber",
  LAB: "labGroupNumber",
};

const withSession = (query, session) => (session ? query.session(session) : query);

// Advisors may act only on their actively assigned students; Coordinators on all.
const assertAdvisorAssignedToStudent = async (viewer, studentId, session = null) => {
  if (viewer.role !== "ADVISOR") return;
  const advisor = await withSession(Advisor.findOne({ user: viewer.id || viewer._id, advisingSystemStatus: "ACTIVE" }), session).lean();
  const assignment = advisor && await withSession(AdvisorAssignment.findOne({
    advisor: advisor._id, student: studentId, status: "ACTIVE",
  }), session).lean();
  if (!assignment) throw new SlotChangeError("You are not assigned to this student.", 403);
};

// The deadline service reports failures as plain errors with a statusCode.
const checkAdvisingDeadline = async () => {
  try {
    return await verifyAdvisingDeadline();
  } catch (error) {
    if (error.statusCode) throw new SlotChangeError(error.message, error.statusCode, error.code);
    throw error;
  }
};

const formatAssignedAdvisor = (assignment) => (
  assignment?.advisor?.user
    ? {
        fullName: assignment.advisor.user.fullName,
        email: assignment.advisor.user.email,
      }
    : null
);

const toRequestRow = (r, assignedAdvisor = null) => ({
  id: String(r._id),
  student: {
    id: String(r.student?._id || ""),
    studentId: r.student?.studentId || "N/A",
    fullName: r.student?.user?.fullName || "Unknown Student",
    email: r.student?.user?.email || "",
    major: r.student?.major || "",
    studyGroup: r.student?.studyGroup || "",
    currentSemester: r.student?.currentSemester,
  },
  assignedAdvisor: assignedAdvisor || null,
  course: {
    id: String(r.course?._id || ""),
    code: r.course?.code || "N/A",
    name: r.course?.name || "",
    creditHours: r.course?.creditHours,
  },
  componentType: r.componentType,
  currentSlot: r.currentSlot || {},
  requestedReplacementSlot: r.requestedReplacementSlot || null,
  preferenceNote: r.preferenceNote || "",
  status: r.status,
  responseNote: r.responseNote || "",
  decidedBy: r.decidedBy?.fullName ? {
    fullName: r.decidedBy.fullName, role: r.decidedBy.role,
  } : null,
  submittedAt: r.submittedAt,
  decidedAt: r.decidedAt,
  withdrawnAt: r.withdrawnAt,
});

const escapeRegex = (string) =>
  String(string).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getFilterOptions = async () => {
  try {
    const [advisorsList, distinctCourseIds] = await Promise.all([
      Advisor.find()
        .populate("user", "fullName email")
        .lean(),
      SlotChangeRequest.distinct("course"),
    ]);

    let courses = [];
    if (distinctCourseIds && distinctCourseIds.length > 0) {
      courses = await Course.find({ _id: { $in: distinctCourseIds } })
        .select("code name")
        .sort({ code: 1 })
        .lean();
    }
    if (!courses || courses.length === 0) {
      courses = await Course.find()
        .select("code name")
        .limit(40)
        .sort({ code: 1 })
        .lean();
    }

    return {
      advisors: (advisorsList || [])
        .filter((a) => a.user)
        .map((a) => ({
          id: String(a._id),
          fullName: a.user?.fullName || "Unknown Advisor",
          email: a.user?.email || "",
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      courses: (courses || []).map((c) => ({
        id: String(c._id),
        code: c.code,
        name: c.name,
      })),
      statuses: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"],
    };
  } catch {
    return {
      advisors: [],
      courses: [],
      statuses: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"],
    };
  }
};

const listSlotChangeRequests = async ({
  user,
  search,
  q,
  status,
  course,
  advisor,
  submissionDate,
  submittedFrom,
  submittedTo,
}) => {
  if (!user || !["ADVISOR", "COORDINATOR"].includes(user.role)) {
    throw new SlotChangeError("Unauthorized to view slot-change requests.", 403);
  }

  const filter = {};

  // 1. Role-based scoping (Requirement 43) & Advisor Filter (Requirement 45)
  if (user.role === "ADVISOR") {
    const advisorDoc = await Advisor.findOne({ user: user.id || user._id, advisingSystemStatus: "ACTIVE" });
    if (!advisorDoc) {
      return { count: 0, requests: [], filterOptions: await getFilterOptions() };
    }

    const activeAssignments = await AdvisorAssignment.find({
      advisor: advisorDoc._id,
      status: "ACTIVE",
    })
      .select("student")
      .lean();

    const assignedStudentIds = activeAssignments.map((a) => a.student);
    if (assignedStudentIds.length === 0) {
      return { count: 0, requests: [], filterOptions: await getFilterOptions() };
    }

    filter.student = { $in: assignedStudentIds };
  } else if (advisor) {
    // Coordinator or Admin filters by a specific advisor (Requirement 45)
    const advisorAssignments = await AdvisorAssignment.find({
      advisor,
      status: "ACTIVE",
    })
      .select("student")
      .lean();

    const assignedStudentIds = advisorAssignments.map((a) => a.student);
    if (assignedStudentIds.length === 0) {
      return { count: 0, requests: [], filterOptions: await getFilterOptions() };
    }
    filter.student = { $in: assignedStudentIds };
  }

  // 2. Status filter (Requirement 45)
  if (status) {
    filter.status = String(status).trim().toUpperCase();
  }

  // 3. Course filter (Requirement 45)
  if (course) {
    const trimmedCourse = String(course).trim();
    if (mongoose.Types.ObjectId.isValid(trimmedCourse)) {
      filter.course = trimmedCourse;
    } else {
      const courseDoc = await Course.findOne({
        code: new RegExp(`^${escapeRegex(trimmedCourse)}$`, "i"),
      })
        .select("_id")
        .lean();

      if (courseDoc) {
        filter.course = courseDoc._id;
      } else {
        // Course does not exist
        return { count: 0, requests: [], filterOptions: await getFilterOptions() };
      }
    }
  }

  // 4. Submission Date filter (Requirement 45)
  if (submissionDate) {
    const parsedDate = new Date(submissionDate);
    if (!Number.isNaN(parsedDate.getTime())) {
      const startOfDay = new Date(parsedDate);
      startOfDay.setUTCHours(0, 0, 0, 0);
      const endOfDay = new Date(parsedDate);
      endOfDay.setUTCHours(23, 59, 59, 999);
      filter.submittedAt = { $gte: startOfDay, $lte: endOfDay };
    }
  } else if (submittedFrom || submittedTo) {
    const dateRangeFilter = {};
    if (submittedFrom) {
      const fromDate = new Date(submittedFrom);
      if (!Number.isNaN(fromDate.getTime())) {
        fromDate.setUTCHours(0, 0, 0, 0);
        dateRangeFilter.$gte = fromDate;
      }
    }
    if (submittedTo) {
      const toDate = new Date(submittedTo);
      if (!Number.isNaN(toDate.getTime())) {
        toDate.setUTCHours(23, 59, 59, 999);
        dateRangeFilter.$lte = toDate;
      }
    }
    if (Object.keys(dateRangeFilter).length > 0) {
      filter.submittedAt = dateRangeFilter;
    }
  }

  // 5. Search filter (Requirement 44): student ID, student name, or course code
  const searchQuery = String(search || q || "").trim();
  if (searchQuery) {
    const searchRegex = new RegExp(escapeRegex(searchQuery), "i");

    const [matchingStudentsByNumber, matchingUsers, matchingCourses] = await Promise.all([
      Student.find({ studentId: searchRegex }).select("_id").lean(),
      User.find({ fullName: searchRegex }).select("_id").lean(),
      Course.find({
        $or: [{ code: searchRegex }, { name: searchRegex }],
      })
        .select("_id")
        .lean(),
    ]);

    const matchingUsersIds = matchingUsers.map((u) => u._id);
    const studentsByUsers = await Student.find({
      user: { $in: matchingUsersIds },
    })
      .select("_id")
      .lean();

    const combinedStudentIds = [
      ...matchingStudentsByNumber.map((s) => s._id),
      ...studentsByUsers.map((s) => s._id),
    ];
    const combinedCourseIds = matchingCourses.map((c) => c._id);

    const searchConditions = [];
    if (combinedStudentIds.length > 0) {
      searchConditions.push({ student: { $in: combinedStudentIds } });
    }
    if (combinedCourseIds.length > 0) {
      searchConditions.push({ course: { $in: combinedCourseIds } });
    }

    if (searchConditions.length === 0) {
      // Nothing matched the search query
      return { count: 0, requests: [], filterOptions: await getFilterOptions() };
    }

    // Combine with existing filter
    if (filter.student) {
      if (filter.$and) {
        filter.$and.push({ $or: searchConditions });
      } else {
        filter.$and = [{ student: filter.student }, { $or: searchConditions }];
        delete filter.student;
      }
    } else {
      filter.$or = searchConditions;
    }
  }

  const [rawRequests, filterOptions] = await Promise.all([
    SlotChangeRequest.find(filter)
      .populate({
        path: "student",
        select: "studentId major currentSemester studyGroup user",
        populate: {
          path: "user",
          select: "fullName email",
        },
      })
      .populate("course", "code name creditHours")
      .populate("decidedBy", "fullName role")
      .sort({ submittedAt: -1, createdAt: -1 })
      .lean(),
    getFilterOptions(),
  ]);

  const advisorByStudentId = new Map();
  const studentIds = [
    ...new Set(rawRequests.map((r) => r.student?._id).filter(Boolean).map(String)),
  ];
  if (studentIds.length > 0) {
    const assignments = await AdvisorAssignment.find({
      student: { $in: studentIds },
      status: "ACTIVE",
    })
      .select("student advisor")
      .populate({
        path: "advisor",
        select: "user",
        populate: { path: "user", select: "fullName email" },
      })
      .lean();

    for (const assignment of assignments) {
      const formatted = formatAssignedAdvisor(assignment);
      if (formatted) advisorByStudentId.set(String(assignment.student), formatted);
    }
  }

  const requests = rawRequests.map((r) =>
    toRequestRow(r, advisorByStudentId.get(String(r.student?._id)) || null)
  );

  return {
    count: requests.length,
    requests,
    filterOptions,
  };
};

const getMySlotChangeRequests = async (viewer) => {
  if (!viewer || viewer.role !== "STUDENT") {
    throw new SlotChangeError("Only advising students can view their own slot-change requests.", 403);
  }

  const student = await Student.findOne({ user: viewer.id }).select("_id studentId studentType").lean();
  if (!student) {
    throw new SlotChangeError("No student profile is linked to this account.", 404);
  }

  if (student.studentType !== "ADVISING") {
    throw new SlotChangeError("Only advising students can view their own slot-change requests.", 403);
  }

  const requests = await SlotChangeRequest.find({ student: student._id })
    .populate({
      path: "course",
      select: "code name creditHours",
    })
    .populate("decidedBy", "fullName role")
    .sort({ submittedAt: -1, createdAt: -1 })
    .lean();

  return {
    count: requests.length,
    requests: requests.map((request) => ({
      id: String(request._id),
      course: request.course
        ? {
            id: String(request.course._id),
            code: request.course.code || "N/A",
            name: request.course.name || "",
            creditHours: request.course.creditHours,
          }
        : null,
      componentType: request.componentType,
      currentSlot: request.currentSlot || null,
      requestedReplacementSlot: request.requestedReplacementSlot || null,
      approvedReplacementSlot:
        request.status === "APPROVED" ? request.requestedReplacementSlot || null : null,
      preferenceNote: request.preferenceNote || "",
      status: request.status,
      responseNote: request.responseNote || "",
      decidedBy: request.decidedBy?.fullName ? {
        fullName: request.decidedBy.fullName, role: request.decidedBy.role,
      } : null,
      submittedAt: request.submittedAt,
      decidedAt: request.decidedAt || null,
      withdrawnAt: request.withdrawnAt || null,
    })),
  };
};

const withdrawSlotChangeRequest = async (viewer, requestId) => {
  if (!viewer || viewer.role !== "STUDENT") {
    throw new SlotChangeError("Only advising students can withdraw their slot-change requests.", 403);
  }

  const student = await Student.findOne({ user: viewer.id }).select("_id studentId studentType").lean();
  if (!student) {
    throw new SlotChangeError("No student profile is linked to this account.", 404);
  }

  if (student.studentType !== "ADVISING") {
    throw new SlotChangeError("Only advising students can withdraw their slot-change requests.", 403);
  }

  if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
    throw new SlotChangeError("Must be a valid 24 character identifier.", 400);
  }

  const request = await SlotChangeRequest.findById(requestId);
  if (!request) {
    throw new SlotChangeError("Slot-change request not found.", 404);
  }

  if (String(request.student) !== String(student._id)) {
    throw new SlotChangeError("You are not authorized to withdraw this slot-change request.", 403);
  }

  if (request.status === "WITHDRAWN") {
    throw new SlotChangeError("This slot-change request has already been withdrawn.", 400);
  }

  if (request.status === "APPROVED") {
    throw new SlotChangeError("Cannot withdraw a slot-change request that has already been approved.", 400);
  }

  if (request.status === "REJECTED") {
    throw new SlotChangeError("Cannot withdraw a slot-change request that has already been rejected.", 400);
  }

  if (request.status !== "PENDING") {
    throw new SlotChangeError(`Cannot withdraw a slot-change request with status ${request.status}.`, 400);
  }

  request.status = "WITHDRAWN";
  request.withdrawnAt = new Date();
  try {
    // Optimistic concurrency: fails if an Advisor or Coordinator decided the
    // request after it was read above.
    await request.save();
  } catch (error) {
    if (error instanceof mongoose.Error.VersionError) {
      throw new SlotChangeError("This request was just decided and can no longer be withdrawn. Reload your requests.", 409);
    }
    throw error;
  }

  // Requirement 119: Advisor receives notification when an assigned student withdraws a slot-change request
  try {
    await notifyAdvisorOnSlotChangeWithdrawal({
      studentObjectId: student._id,
      requestId: request._id,
      courseId: request.course,
    });
  } catch (notifErr) {
    console.error("Failed to notify advisor on slot-change withdrawal:", notifErr);
  }

  return {
    message: "Slot-change request withdrawn successfully.",
    request: {
      id: String(request._id),
      status: request.status,
      withdrawnAt: request.withdrawnAt,
    },
  };
};

// Requirement 40: an Advising Student asks to change one assigned lecture,
// tutorial or lab slot of their completed schedule before it is processed.
const createSlotChangeRequest = async (viewer, body) => {
  if (!viewer || viewer.role !== "STUDENT") {
    throw new SlotChangeError("Only students can request slot changes.", 403);
  }

  const student = await Student.findOne({ user: viewer.id }).select("_id studentType major").lean();
  if (!student || student.studentType !== "ADVISING") {
    throw new SlotChangeError("Only advising students can request slot changes.", 403);
  }

  const course = body?.course || body?.courseId;
  const { componentType, currentSlot, preferenceNote } = body || {};
  const field = COMPONENT_FIELDS[componentType];
  if (!field || !currentSlot || !course) {
    throw new SlotChangeError("A course, component type and current slot are required.", 400);
  }

  const term = await checkAdvisingDeadline();

  const schedule = await Schedule.findOne({
    student: student._id, academicTerm: term._id, scheduleType: "ADVISING",
  }).lean();
  if (!schedule) throw new SlotChangeError("No schedule found for this term.", 404);
  if (schedule.status !== "READY_FOR_STUDENT_REVIEW") {
    throw new SlotChangeError("Requests can only be made while the schedule is Ready for Student Review.", 403);
  }

  // The student must identify a slot that is really assigned to them.
  const entry = schedule.entries.find((item) => String(item.course) === String(course));
  if (!entry || entry[field] == null || entry[field] !== currentSlot.groupNumber ||
      String(entry.courseOffering) !== String(currentSlot.courseOffering)) {
    throw new SlotChangeError("The requested slot is not currently assigned to your schedule.", 400);
  }
  const offering = await CourseOffering.findById(entry.courseOffering).lean();
  const assignedRow = (offering?.groups || [])
    .map((group) => mapOfferingGroup(group, offering.groups, offering.eligibleGroups))
    .find((group) => group.type === componentType && group.groupNumber === entry[field] &&
      (!group.major || group.major === student.major) && group.day === currentSlot.day &&
      group.startTime === currentSlot.startTime && group.endTime === currentSlot.endTime &&
      group.room === currentSlot.room);
  if (!assignedRow) {
    throw new SlotChangeError("The slot details do not match your assigned slot. Reload your schedule.", 400);
  }

  const note = preferenceNote ? preferenceNote.trim() : "";
  const session = await mongoose.startSession();
  let request;
  try {
    await session.withTransaction(async () => {
      // Lock the schedule so the status check and duplicate check cannot race
      // with another submission or with the schedule leaving review. Require
      // the version whose assigned slot was validated above as well.
      const locked = await Schedule.updateOne(
        { _id: schedule._id, status: "READY_FOR_STUDENT_REVIEW", version: schedule.version },
        { $inc: { __v: 1 } },
        { session, timestamps: false }
      );
      if (locked.matchedCount !== 1) {
        const stillInReview = await Schedule.exists({
          _id: schedule._id, status: "READY_FOR_STUDENT_REVIEW",
        }).session(session);
        if (stillInReview) {
          throw new SlotChangeError("Your schedule has changed. Reload it before requesting a slot change.", 409);
        }
        throw new SlotChangeError("Requests can only be made while the schedule is Ready for Student Review.", 403);
      }
      const duplicate = await SlotChangeRequest.exists({
        student: student._id, schedule: schedule._id, course: entry.course, componentType, status: "PENDING",
      }).session(session);
      if (duplicate) {
        throw new SlotChangeError("You already have a pending slot-change request for this slot.", 409);
      }
      [request] = await SlotChangeRequest.create([{
        student: student._id,
        schedule: schedule._id,
        course: entry.course,
        componentType,
        currentSlot: {
          courseOffering: entry.courseOffering,
          groupNumber: assignedRow.groupNumber,
          day: assignedRow.day,
          startTime: assignedRow.startTime,
          endTime: assignedRow.endTime,
          room: assignedRow.room,
        },
        ...(note ? { preferenceNote: note } : {}),
        status: "PENDING",
      }], { session });
    });
  } finally {
    await session.endSession();
  }

  // Requirement 119: Advisor receives notification when an assigned student submits a slot-change request
  if (request) {
    try {
      await notifyAdvisorOnSlotChangeSubmission({
        studentObjectId: student._id,
        requestId: request._id,
        courseId: entry.course,
      });
    } catch (notifErr) {
      console.error("Failed to notify advisor on slot-change submission:", notifErr);
    }
  }

  return {
    message: "Slot-change request submitted successfully.",
    request: {
      id: String(request._id),
      status: request.status,
      submittedAt: request.submittedAt,
    },
  };
};

// Requirement 46: open one request's details from the search/filter results.
const getSlotChangeRequestDetails = async (viewer, requestId) => {
  if (!viewer || !["ADVISOR", "COORDINATOR"].includes(viewer.role)) {
    throw new SlotChangeError("Only advisors and coordinators can view slot-change request details.", 403);
  }
  if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
    throw new SlotChangeError("Must be a valid 24 character identifier.", 400);
  }

  const request = await SlotChangeRequest.findById(requestId)
    .populate({
      path: "student",
      select: "studentId major currentSemester studyGroup user",
      populate: { path: "user", select: "fullName email" },
    })
    .populate("course", "code name creditHours")
    .populate("decidedBy", "fullName email role")
    .lean();
  if (!request) throw new SlotChangeError("Slot-change request not found.", 404);

  const studentId = request.student?._id;
  await assertAdvisorAssignedToStudent(viewer, studentId);

  const assignment = studentId
    ? await AdvisorAssignment.findOne({ student: studentId, status: "ACTIVE" })
      .populate({ path: "advisor", select: "user", populate: { path: "user", select: "fullName email" } })
      .lean()
    : null;

  const assignedAdvisor = formatAssignedAdvisor(assignment);

  return {
    request: {
      ...toRequestRow(request, assignedAdvisor),
      scheduleId: String(request.schedule),
      decidedBy: request.decidedBy
        ? { fullName: request.decidedBy.fullName, email: request.decidedBy.email, role: request.decidedBy.role }
        : null,
    },
  };
};

const decisionResult = (request) => ({
  id: String(request._id),
  status: request.status,
  responseNote: request.responseNote || "",
  decidedAt: request.decidedAt,
  approvedReplacementSlot: request.status === "APPROVED" ? request.requestedReplacementSlot : null,
});

const sameRow = (slot, row) => slot.day === row.day && slot.startTime === row.startTime &&
  slot.endTime === row.endTime && slot.room === row.room;

// Requirement 48: approve (with the exact replacement slot) or reject a
// pending request, with an optional response note.
const decideSlotChangeRequest = async (viewer, requestId, body) => {
  if (!viewer || !["ADVISOR", "COORDINATOR"].includes(viewer.role)) {
    throw new SlotChangeError("Unauthorized to decide on slot-change requests.", 403);
  }
  if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
    throw new SlotChangeError("Must be a valid 24 character identifier.", 400);
  }

  const { decision: decisionInput, status: statusInput, replacementSlot: replInput, approvedReplacementSlot, responseNote } = body || {};
  const decision = decisionInput || statusInput;
  const replacementSlot = replInput || approvedReplacementSlot;
  if (!["APPROVED", "REJECTED"].includes(decision)) {
    throw new SlotChangeError("Decision must be APPROVED or REJECTED.", 400);
  }
  if (decision === "APPROVED" && !replacementSlot) {
    throw new SlotChangeError("A replacement slot is required for approval.", 400);
  }
  const note = responseNote ? responseNote.trim() : "";
  const decided = {
    status: decision,
    decidedAt: new Date(),
    decidedBy: viewer.id,
    ...(note ? { responseNote: note } : {}),
  };
  const raced = () => new SlotChangeError("This request changed while it was being decided. Reload and try again.", 409);

  if (decision === "REJECTED") {
    const request = await SlotChangeRequest.findById(requestId).lean();
    if (!request) throw new SlotChangeError("Slot-change request not found.", 404);
    await assertAdvisorAssignedToStudent(viewer, request.student);
    if (request.status !== "PENDING") throw new SlotChangeError("This request has already been decided.", 400);

    const updated = await SlotChangeRequest.findOneAndUpdate(
      { _id: request._id, status: "PENDING" },
      { $set: decided, $inc: { __v: 1 } },
      { returnDocument: "after", runValidators: true }
    ).lean();
    if (!updated) throw raced();

    // Requirement 117: Advising student receives notification on slot-change decision
    try {
      await notifyStudentOnSlotChangeDecision({
        studentObjectId: request.student,
        requestId: updated._id,
        courseCode: request.course?.code,
        status: "REJECTED",
        responseNote: updated.responseNote,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on slot-change decision:", notifErr);
    }

    await announceSlotDecisionToAdvisor(viewer, updated);

    return { message: "Slot-change request rejected successfully.", request: decisionResult(updated) };
  }

  // Loaded here to avoid a circular import (the comparison service imports this module).
  const { loadSlotRequestContext, analyzeSlotRequest } = require("./slotComparisonService");
  const session = await mongoose.startSession();
  let approved;
  try {
    await session.withTransaction(async () => {
      const request = await SlotChangeRequest.findById(requestId).session(session).lean();
      if (!request) throw new SlotChangeError("Slot-change request not found.", 404);
      await assertAdvisorAssignedToStudent(viewer, request.student, session);
      if (request.status !== "PENDING") throw new SlotChangeError("This request has already been decided.", 400);

      const context = await loadSlotRequestContext(request, session);
      const { schedule } = context;
      if (schedule.status !== "READY_FOR_STUDENT_REVIEW") {
        throw new SlotChangeError("Slot changes can only be approved while the schedule is Ready for Student Review.", 409);
      }
      // Reuses the Requirement 47 comparison rules for capacity and clashes.
      const { entry, field, offering, currentNumber, buckets, describe } = analyzeSlotRequest(context);
      if (currentNumber !== request.currentSlot.groupNumber ||
          String(entry.courseOffering) !== String(request.currentSlot.courseOffering)) {
        throw new SlotChangeError("The student's assigned slot has changed since this request was submitted.", 409);
      }
      if (!buckets.get(currentNumber)?.some((row) => sameRow(request.currentSlot, row))) {
        throw new SlotChangeError("The student's assigned slot has changed since this request was submitted.", 409);
      }
      if (String(replacementSlot.courseOffering) !== String(offering._id)) {
        throw new SlotChangeError("The replacement slot must belong to the same course offering as the current slot.", 400);
      }
      if (replacementSlot.groupNumber === currentNumber) {
        throw new SlotChangeError("The replacement slot must be different from the current slot.", 400);
      }
      const newRows = buckets.get(replacementSlot.groupNumber);
      if (!newRows) {
        throw new SlotChangeError(`No ${request.componentType.toLowerCase()} group ${replacementSlot.groupNumber} exists for this course.`, 404);
      }
      if (replacementSlot.day && !newRows.some((row) => sameRow(replacementSlot, row))) {
        throw new SlotChangeError("The replacement slot details do not match the selected group.", 400);
      }
      const option = describe(replacementSlot.groupNumber, newRows);
      if (option.remainingSeats <= 0) throw new SlotChangeError("The replacement slot is now full.", 409);
      if (option.clashes.length) {
        const courses = [...new Set(option.clashes.map((clash) => clash.courseCode))].join(", ");
        throw new SlotChangeError(`The replacement slot clashes with the student's timetable (${courses}).`, 409);
      }
      if (option.restrictions.length) throw new SlotChangeError(option.restrictions.join(" "), 409);

      // Take a seat in every row of the new group. The capacity condition is
      // part of the update, so the final seat cannot be given out twice.
      for (const row of newRows) {
        const taken = await CourseOffering.updateOne(
          { _id: offering._id, groups: { $elemMatch: { _id: row.id, assignedStudentCount: { $lt: row.maximumCapacity } } } },
          { $inc: { "groups.$.assignedStudentCount": 1 } },
          { session }
        );
        if (taken.modifiedCount !== 1) throw new SlotChangeError("The replacement slot is now full.", 409);
      }
      // Free the seat in every row of the old group (never below zero).
      for (const row of buckets.get(currentNumber)) {
        const freed = await CourseOffering.updateOne(
          { _id: offering._id, groups: { $elemMatch: { _id: row.id, assignedStudentCount: { $gt: 0 } } } },
          { $inc: { "groups.$.assignedStudentCount": -1 } },
          { session }
        );
        if (freed.modifiedCount !== 1) {
          throw new SlotChangeError("The current slot's seat count is out of sync. Ask an administrator to reconcile the offering before approving.", 409);
        }
      }

      const updatedSchedule = await Schedule.findOneAndUpdate(
        {
          _id: schedule._id,
          status: "READY_FOR_STUDENT_REVIEW",
          version: schedule.version,
          entries: { $elemMatch: { course: entry.course, [field]: currentNumber } },
        },
        {
          $set: { [`entries.$[target].${field}`]: replacementSlot.groupNumber, lastUpdatedBy: viewer.id },
          $inc: { version: 1 },
        },
        { session, returnDocument: "after", runValidators: true, arrayFilters: [{ "target.course": entry.course }] }
      );
      if (!updatedSchedule) throw raced();

      const first = newRows[0];
      approved = await SlotChangeRequest.findOneAndUpdate(
        { _id: request._id, status: "PENDING" },
        {
          $set: {
            ...decided,
            requestedReplacementSlot: {
              courseOffering: offering._id,
              groupNumber: replacementSlot.groupNumber,
              day: first.day,
              startTime: first.startTime,
              endTime: first.endTime,
              room: first.room,
            },
          },
          $inc: { __v: 1 },
        },
        { session, returnDocument: "after", runValidators: true }
      ).lean();
      if (!approved) throw raced();
    });
  } finally {
    await session.endSession();
  }

  // Requirement 117: Advising student receives notification on slot-change decision
  if (approved) {
    try {
      await notifyStudentOnSlotChangeDecision({
        studentObjectId: approved.student,
        requestId: approved._id,
        courseCode: approved.course?.code,
        status: "APPROVED",
        responseNote: approved.responseNote,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on slot-change decision:", notifErr);
    }
    await announceSlotDecisionToAdvisor(viewer, approved);
  }

  return { message: "Slot-change request approved successfully.", request: decisionResult(approved) };
};

module.exports = {
  withdrawSlotChangeRequest,
  createSlotChangeRequest,
  decideSlotChangeRequest,
  getSlotChangeRequestDetails,
  SlotChangeError,
  COMPONENT_FIELDS,
  assertAdvisorAssignedToStudent,
  listSlotChangeRequests,
  getMySlotChangeRequests,
  getFilterOptions,
};
