const mongoose = require("mongoose");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");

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
    const advisorDoc = await Advisor.findOne({ user: user._id });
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

module.exports = {
  SlotChangeError,
  listSlotChangeRequests,
  getFilterOptions,
};
