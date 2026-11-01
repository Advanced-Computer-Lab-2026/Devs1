const mongoose = require("mongoose");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const {
  notifyAdvisorOnSlotChangeSubmission,
  notifyAdvisorOnSlotChangeWithdrawal,
  notifyStudentOnSlotChangeDecision,
} = require("./notificationService");
const { verifyAdvisingDeadline } = require("./deadlineService");

class SlotChangeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "SlotChangeError";
    this.status = status;
  }
}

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
  if (!user || !["ADVISOR", "COORDINATOR", "ADMINISTRATOR"].includes(user.role)) {
    throw new SlotChangeError("Unauthorized to view slot-change requests.", 403);
  }

  const filter = {};

  // 1. Role-based scoping (Requirement 43) & Advisor Filter (Requirement 45)
  if (user.role === "ADVISOR") {
    const advisorDoc = await Advisor.findOne({ user: user.id || user._id });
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
      .sort({ submittedAt: -1, createdAt: -1 })
      .lean(),
    getFilterOptions(),
  ]);

  const requests = rawRequests.map((r) => ({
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
    submittedAt: r.submittedAt,
    decidedAt: r.decidedAt,
    withdrawnAt: r.withdrawnAt,
  }));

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
  await request.save();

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

const createSlotChangeRequest = async (viewer, data) => {
  if (!viewer || viewer.role !== "STUDENT") {
    throw new SlotChangeError("Only advising students can request slot changes.", 403);
  }

  const student = await Student.findOne({ user: viewer.id }).select("_id studentId studentType user").lean();
  if (!student) {
    throw new SlotChangeError("No student profile is linked to this account.", 404);
  }

  if (student.studentType !== "ADVISING") {
    throw new SlotChangeError("Only advising students can submit slot-change requests.", 403);
  }

  const schedule = await Schedule.findOne({
    student: student._id,
    scheduleType: "ADVISING",
  });

  if (!schedule) {
    throw new SlotChangeError("No advising schedule found for this student.", 404);
  }

  if (schedule.status !== "READY_FOR_STUDENT_REVIEW") {
    throw new SlotChangeError(
      "Slot-change requests can only be submitted while your schedule is Ready for Student Review.",
      400
    );
  }

  if (schedule.academicTerm) {
    try {
      await verifyAdvisingDeadline(schedule.academicTerm);
    } catch (deadlineErr) {
      throw new SlotChangeError(deadlineErr.message || "The advising deadline has passed.", 400);
    }
  }

  const existingPending = await SlotChangeRequest.findOne({
    student: student._id,
    course: data.courseId,
    componentType: data.componentType,
    status: "PENDING",
  });

  if (existingPending) {
    throw new SlotChangeError(
      `You already have a pending slot-change request for this course ${data.componentType.toLowerCase()}.`,
      400
    );
  }

  const newRequest = new SlotChangeRequest({
    student: student._id,
    schedule: schedule._id,
    course: data.courseId,
    componentType: data.componentType,
    currentSlot: data.currentSlot,
    requestedReplacementSlot: data.requestedReplacementSlot,
    preferenceNote: data.preferenceNote,
    status: "PENDING",
    submittedAt: new Date(),
  });

  await newRequest.save();

  // Requirement 119: Advisor receives notification when an assigned student submits a slot-change request
  try {
    await notifyAdvisorOnSlotChangeSubmission({
      studentObjectId: student._id,
      requestId: newRequest._id,
      courseId: data.courseId,
    });
  } catch (notifErr) {
    console.error("Failed to notify advisor on slot-change submission:", notifErr);
  }

  return {
    message: "Slot-change request submitted successfully.",
    request: {
      id: String(newRequest._id),
      componentType: newRequest.componentType,
      status: newRequest.status,
      preferenceNote: newRequest.preferenceNote,
      submittedAt: newRequest.submittedAt,
    },
  };
};

/**
 * Requirement 49 & 117: Advisor or Coordinator decides an advising student's slot-change request.
 * Dispatches in-app notification to the advising student with the decision.
 */
const decideSlotChangeRequest = async (viewer, requestId, { status, responseNote, approvedReplacementSlot }) => {
  if (!viewer || !["ADVISOR", "COORDINATOR"].includes(viewer.role)) {
    throw new SlotChangeError("Only Advisors and Coordinators can decide slot-change requests.", 403);
  }

  if (!["APPROVED", "REJECTED"].includes(status)) {
    throw new SlotChangeError("Decision status must be either APPROVED or REJECTED.", 400);
  }

  const request = await SlotChangeRequest.findById(requestId).populate("course", "code name");
  if (!request) {
    throw new SlotChangeError("Slot-change request not found.", 404);
  }

  if (request.status !== "PENDING") {
    throw new SlotChangeError(`Cannot decide a slot-change request with status ${request.status}.`, 409);
  }

  request.status = status;
  request.responseNote = responseNote ? responseNote.trim() : "";
  request.decidedAt = new Date();
  request.decidedBy = viewer.id || viewer._id;
  if (status === "APPROVED" && approvedReplacementSlot) {
    request.requestedReplacementSlot = approvedReplacementSlot;
  }

  await request.save();

  // Requirement 117: Advising student receives notification on slot-change decision
  try {
    await notifyStudentOnSlotChangeDecision({
      studentObjectId: request.student,
      requestId: request._id,
      courseCode: request.course?.code,
      status: request.status,
      responseNote: request.responseNote,
    });
  } catch (notifErr) {
    console.error("Failed to notify student on slot-change decision:", notifErr);
  }

  return {
    message: `Slot-change request ${status.toLowerCase()} successfully.`,
    request: {
      id: String(request._id),
      status: request.status,
      responseNote: request.responseNote,
      decidedAt: request.decidedAt,
    },
  };
};

module.exports = {
  withdrawSlotChangeRequest,
  createSlotChangeRequest,
  decideSlotChangeRequest,
  SlotChangeError,
  listSlotChangeRequests,
  getMySlotChangeRequests,
  getFilterOptions,
};
