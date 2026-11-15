const Advisor = require("../models/Advisor");
const AcademicTerm = require("../models/AcademicTerm");
const Course = require("../models/Course");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Student = require("../models/Student");
const User = require("../models/User");
const { graduatingWithinOneYear } = require("./advisingStudentService");
const { notifyStudentOnExtraHoursDecision, notifyAffectedUsers } = require("./notificationService");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const decisionPriority = (request) => {
  if (request.requestStatus !== "OPEN") return 2;
  if (request.decisionStatus === "APPROVED") return 0;
  if (request.decisionStatus === "PENDING") return 1;
  return 2;
};

// Keep one active approved or pending request for each student, term and course.
// A whole request is hidden only when every course in it is already covered by
// earlier retained requests, so unique courses in multi-course requests remain visible.
const findFullyCoveredDuplicateRequestIds = (requests) => {
  const groups = new Map();
  for (const request of requests) {
    if (!request.student || !request.academicTerm) continue;
    const key = `${request.student}:${request.academicTerm}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(request);
  }

  const duplicateIds = [];
  for (const group of groups.values()) {
    group.sort((left, right) => decisionPriority(left) - decisionPriority(right) ||
      new Date(left.submittedAt || 0) - new Date(right.submittedAt || 0) ||
      String(left._id).localeCompare(String(right._id)));

    const coveredCourses = new Set();
    for (const request of group) {
      const courseIds = [...new Set((request.requestedItems || [])
        .map((item) => item.course)
        .filter(Boolean)
        .map((course) => String(course).toLowerCase()))];

      if (courseIds.length && courseIds.every((courseId) => coveredCourses.has(courseId))) {
        duplicateIds.push(request._id);
      }

      if (decisionPriority(request) < 2) {
        courseIds.forEach((courseId) => coveredCourses.add(courseId));
      }
    }
  }
  return duplicateIds;
};

// Requirements 85-86: apply student search and request filters before loading display data.
const getExtraHoursRequests = async (filters = {}) => {
  const query = {};

  if (filters.studentId) {
    const students = await Student.find({
      studentId: new RegExp(escapeRegex(filters.studentId)),
    }).select("_id").lean();
    if (!students.length) return [];
    query.student = { $in: students.map((student) => student._id) };
  }

  if (filters.requestingAdvisor) {
    const expression = new RegExp(escapeRegex(filters.requestingAdvisor), "i");
    const advisorUsers = await User.find({
      role: "ADVISOR",
      $or: [{ fullName: expression }, { email: expression }],
    }).select("_id").lean();
    const advisorIds = advisorUsers.length
      ? await Advisor.find({ user: { $in: advisorUsers.map((user) => user._id) } }).distinct("_id")
      : [];
    query.requestingAdvisor = { $in: advisorIds };
  }

  if (filters.decisionStatus) query.decisionStatus = filters.decisionStatus;

  if (filters.settlementOption === "NOT_SELECTED") {
    query.$or = [
      { settlementOption: { $exists: false } },
      { settlementOption: null },
    ];
  } else if (filters.settlementOption) {
    query.settlementOption = filters.settlementOption;
  }

  if (filters.settlementStatus) query.settlementStatus = filters.settlementStatus;

  // Apply duplicate suppression before the coordinator's filters. Otherwise a
  // status filter could hide the retained request and expose its duplicate.
  const duplicateCandidates = await ExtraHoursRequest.find({
    requestStatus: { $in: ["OPEN", "WITHDRAWN"] },
  }).select("_id student academicTerm requestedItems.course decisionStatus requestStatus submittedAt").lean();
  const duplicateIds = findFullyCoveredDuplicateRequestIds(duplicateCandidates);
  if (duplicateIds.length) query._id = { $nin: duplicateIds };

  const rows = await ExtraHoursRequest.find(query)
    .sort({ submittedAt: -1, _id: -1 })
    .populate({
      path: "student",
      select: "studentId user",
      populate: { path: "user", select: "fullName" },
    })
    .populate({
      path: "requestingAdvisor",
      populate: { path: "user", select: "fullName email" },
    })
    .populate({ path: "academicTerm", select: "academicYear season" })
    .populate({ path: "requestedItems.course", select: "code name creditHours" })
    .lean();

  return rows.map((request) => ({
    id: String(request._id),
    student: request.student ? {
      studentId: request.student.studentId,
      fullName: request.student.user?.fullName || "Unknown student",
    } : null,
    requestingAdvisor: request.requestingAdvisor ? {
      fullName: request.requestingAdvisor.user?.fullName || "Unknown Advisor",
      email: request.requestingAdvisor.user?.email || "",
    } : null,
    academicTerm: request.academicTerm ? {
      academicYear: request.academicTerm.academicYear,
      season: request.academicTerm.season,
    } : null,
    requestedItems: (request.requestedItems || []).map((item) => ({
      courseCode: item.course?.code || "Course unavailable",
      courseName: item.course?.name || "",
      requestedHours: item.requestedHours,
      pricingCategory: item.pricingCategory,
      pricePerHour: item.pricePerHour,
      subtotal: item.subtotal,
    })),
    totalRequestedHours: request.totalRequestedHours,
    totalCost: request.totalCost,
    bachelorProjectCompanion: Boolean(request.bachelorProjectCompanion),
    eligibility: request.eligibilitySnapshot ? {
      academicStanding: request.eligibilitySnapshot.academicStanding || "",
      probationStudent: request.eligibilitySnapshot.probationStudent,
      graduatingWithinOneYear: request.eligibilitySnapshot.graduatingWithinOneYear,
      currentCreditHours: request.eligibilitySnapshot.currentCreditHours,
      resultingCreditHours: request.eligibilitySnapshot.resultingCreditHours,
      maximumCreditHours: request.eligibilitySnapshot.maximumCreditHours,
      eligible: request.eligibilitySnapshot.eligible,
      reasons: request.eligibilitySnapshot.reasons || [],
    } : null,
    decisionStatus: request.decisionStatus,
    decisionNote: request.decisionNote || "",
    settlementOption: request.settlementOption || null,
    settlementStatus: request.settlementStatus,
    submittedAt: request.submittedAt,
  }));
};

const verifyExtraHoursRequestForApproval = async (request, session) => {
  const student = await Student.findById(request.student)
    .select("studentId studentType academicStanding")
    .session(session)
    .lean();
  const advisor = await Advisor.findById(request.requestingAdvisor)
    .select("_id")
    .session(session)
    .lean();
  const academicTerm = await AcademicTerm.findById(request.academicTerm)
    .select("_id")
    .session(session)
    .lean();
  if (!student || student.studentType !== "ADVISING" || !advisor || !academicTerm) {
    throw httpError(409, "The request has a missing or invalid student, Advisor or academic-term reference.");
  }

  const snapshot = request.eligibilitySnapshot;
  if (!snapshot?.eligible || snapshot.probationStudent || student.academicStanding === "PROBATION") {
    throw httpError(409, "This request does not satisfy the extra-hours eligibility rules and cannot be approved.");
  }

  const standardAllowance = request.standardCreditHourAllowance;
  // Requirement 60: courses taken with the bachelor project are all extra hours
  // and are limited by the four-course mix rather than the +3-hour limit.
  const bachelor = Boolean(request.bachelorProjectCompanion);
  if (!bachelor && snapshot.graduatingWithinOneYear &&
      !await graduatingWithinOneYear(student._id, new Date(), session)) {
    throw httpError(409, "The student no longer has an accepted graduation plan within one year.");
  }
  const expectedMaximum = bachelor || snapshot.graduatingWithinOneYear ? 34 : Math.min(34, standardAllowance + 3);
  if (bachelor && (standardAllowance !== 0 || (request.requestedItems || []).length > 4)) {
    throw httpError(409, "The stored bachelor-project request does not satisfy the bachelor-project course limits.");
  }
  if (!Number.isInteger(standardAllowance) || standardAllowance < 0 ||
      snapshot.maximumCreditHours !== expectedMaximum ||
      !Number.isInteger(snapshot.currentCreditHours) || !Number.isInteger(snapshot.resultingCreditHours) ||
      snapshot.resultingCreditHours < snapshot.currentCreditHours ||
      !Number.isInteger(request.totalRequestedHours) || request.totalRequestedHours < 1 ||
      !Number.isInteger(request.totalAllowedCreditHours) ||
      snapshot.resultingCreditHours <= standardAllowance ||
      snapshot.resultingCreditHours > expectedMaximum || snapshot.resultingCreditHours > 34 ||
      request.totalAllowedCreditHours > expectedMaximum || request.totalAllowedCreditHours > 34 ||
      request.totalAllowedCreditHours !== Math.max(standardAllowance + request.totalRequestedHours, snapshot.resultingCreditHours)) {
    throw httpError(409, "The stored eligibility details do not satisfy the extra-hours credit limits.");
  }

  const items = request.requestedItems || [];
  if (!items.length) throw httpError(409, "The request has no itemized courses and cannot be approved.");
  let totalHours = 0;
  let totalCost = 0;
  const courseIds = [];
  for (const item of items) {
    const expectedPrice = item.pricingCategory === "REPEATED_COURSE" ? 1000
      : item.pricingCategory === "NEW_COURSE" ? 800 : null;
    if (!Number.isInteger(item.requestedHours) || item.requestedHours < 1 || item.requestedHours > 8 ||
        expectedPrice === null || item.pricePerHour !== expectedPrice ||
        item.subtotal !== item.requestedHours * expectedPrice) {
      throw httpError(409, "The itemized course hours or prices do not match the extra-hours pricing rules.");
    }
    totalHours += item.requestedHours;
    totalCost += item.subtotal;
    courseIds.push(item.course);
  }
  if (new Set(courseIds.map(String)).size !== courseIds.length ||
      totalHours !== request.totalRequestedHours || totalCost !== request.totalCost) {
    throw httpError(409, "The itemized totals do not match the request totals.");
  }

  const courses = await Course.find({ _id: { $in: courseIds } }).select("_id").session(session).lean();
  if (courses.length !== courseIds.length) {
    throw httpError(409, "One or more requested courses no longer exist and the request cannot be approved.");
  }
  return student;
};

// Requirement 87: record one final decision atomically; approval only unlocks
// settlement choice and does not modify the student's schedule.
const decideExtraHoursRequest = async (viewer, requestId, input = {}) => {
  if (viewer?.role !== "COORDINATOR") {
    throw httpError(403, "Only Coordinators can decide extra-hours requests.");
  }
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid extra-hours request identifier is required.");
  }
  const status = input.status;
  const responseNote = typeof input.responseNote === "string" ? input.responseNote.trim() : "";
  if (! ["APPROVED", "REJECTED"].includes(status) || !responseNote || responseNote.length > 2000) {
    throw httpError(400, "An approval or rejection and a response note of 1 to 2000 characters are required.");
  }

  const session = await ExtraHoursRequest.startSession();
  let studentObjectId = null;
  let totalHours = null;
  let result;
  try {
    await session.withTransaction(async () => {
      const coordinator = await User.findById(viewer.id)
        .select("role accountStatus")
        .session(session)
        .lean();
      if (!coordinator || coordinator.role !== "COORDINATOR" || coordinator.accountStatus !== "ACTIVE") {
        throw httpError(403, "An active Coordinator account is required.");
      }

      const request = await ExtraHoursRequest.findById(requestId).session(session);
      if (!request) throw httpError(404, "Extra-hours request not found.");
      if (request.requestStatus !== "OPEN" || request.decisionStatus !== "PENDING") {
        throw httpError(409, "This request has already been decided or withdrawn.");
      }
      studentObjectId = request.student;
      totalHours = request.totalRequestedHours;

      if (status === "APPROVED") await verifyExtraHoursRequestForApproval(request, session);

      const decidedAt = new Date();
      const updated = await ExtraHoursRequest.findOneAndUpdate(
        { _id: request._id, requestStatus: "OPEN", decisionStatus: "PENDING" },
        { $set: {
          decisionStatus: status,
          decisionNote: responseNote,
          decidedBy: coordinator._id,
          decidedAt,
          ...(status === "APPROVED" ? { settlementStatus: "AWAITING_PAYMENT_CHOICE" } : {}),
        } },
        { new: true, runValidators: true, session }
      );
      if (!updated) throw httpError(409, "This request was decided by another Coordinator. Reload the request list.");
      result = {
        requestId: String(updated._id),
        status: updated.decisionStatus,
        responseNote: updated.decisionNote,
        settlementStatus: updated.settlementStatus,
        decidedAt: updated.decidedAt,
      };
    });

    // Requirement 117: Advising student receives notification on extra-hours decision
    if (result && studentObjectId) {
      try {
        await notifyStudentOnExtraHoursDecision({
          studentObjectId,
          requestId: result.requestId,
          status: result.status,
          requestedHours: totalHours,
          decisionNote: result.responseNote,
        });
      } catch (notifErr) {
        console.error("Failed to notify student on extra-hours decision:", notifErr);
      }
      try {
        const request = await ExtraHoursRequest.findById(requestId).select("requestingAdvisor").lean();
        const advisor = request ? await Advisor.findById(request.requestingAdvisor).select("user").lean() : null;
        await notifyAffectedUsers({ actorUserId: viewer.id, recipientUserIds: [advisor?.user],
          type: "EXTRA_HOURS_DECIDED_ADVISOR", title: "Extra-hours request decision",
          message: `Your extra-hours request was ${result.status.toLowerCase()}. ${result.responseNote}`,
          relatedEntity: { entityType: "ExtraHoursRequest", entityId: requestId } });
      } catch (error) { console.error("Failed to notify requesting advisor:", error); }
    }

    return result;
  } finally {
    await session.endSession();
  }
};

module.exports = { getExtraHoursRequests, decideExtraHoursRequest };
