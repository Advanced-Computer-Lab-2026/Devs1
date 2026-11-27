const User = require("../models/User");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const WholeScheduleSwapRequest = require("../models/WholeScheduleSwapRequest");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { deriveWorkflow } = require("./advisingStudentService");
const { sendAdvisorMembershipNotification } = require("./emailService");
const { notifyAdvisorOnStudentAssignment, notifyAffectedUsers } = require("./notificationService");
const assignmentError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Requirement 6: status is derived from recorded schedule and request actions.
const deriveNormalWorkflow = (schedule, swapRequest) => {
  if (swapRequest) {
    const statuses = {
      OPEN: ["Swap Request Open", "Student to complete or withdraw the swap request", "STUDENT"],
      COMPLETED: ["Swap Completed", null, null],
      WITHDRAWN: ["Swap Withdrawn", null, null],
      EXPIRED: ["Swap Expired", null, null],
    };
    const [status, blockingStep, waitingOn] = statuses[swapRequest.status];
    return { status, label: status, blockingStep, waitingOn };
  }
  return schedule
    ? { status: "Schedule Assigned", label: "Schedule Assigned", blockingStep: null, waitingOn: null }
    : { status: "NOT_STARTED", label: "Not Started", blockingStep: "Coordinator to assign a schedule", waitingOn: "COORDINATOR" };
};

const matches = (value, query) =>
  String(value || "").toLowerCase().includes(String(query || "").toLowerCase());

// Requirement 7: find students by ID, full name, or GUC email.
const searchStudentRows = (rows, search) => {
  const query = String(search || "").trim().toLowerCase();
  if (!query) return rows;

  return rows.filter((row) =>
    matches(row.studentId, query) ||
    matches(row.fullName, query) ||
    matches(row.email, query)
  );
};

// Requirement 8: apply each supported student-directory filter.
const filterStudentRows = (rows, filters = {}) => {
  let filteredRows = rows;

  if (filters.studentType) {
    filteredRows = filteredRows.filter(
      (row) => row.studentType === filters.studentType.toUpperCase()
    );
  }
  if (filters.advisor) {
    const advisorQuery = String(filters.advisor).trim().toLowerCase().replace(/\s+/g, " ");
    // Requirement 8: accept the "Not assigned" label shown in the table and
    // suggestion list, as well as the "unassigned" value the list submits.
    const unassigned = advisorQuery === "unassigned" || advisorQuery === "not assigned";
    filteredRows = filteredRows.filter((row) => {
      if (unassigned) return !row.advisor;
      return row.advisor && [row.advisor.id, row.advisor.email, row.advisor.fullName]
        .some((value) => matches(value, advisorQuery));
    });
  }
  if (filters.major) {
    filteredRows = filteredRows.filter(
      (row) => row.major === filters.major.toUpperCase()
    );
  }
  if (filters.currentSemester) {
    filteredRows = filteredRows.filter(
      (row) => row.currentSemester === Number(filters.currentSemester)
    );
  }
  if (filters.academicStanding) {
    filteredRows = filteredRows.filter(
      (row) => row.academicStanding === filters.academicStanding.toUpperCase()
    );
  }
  if (filters.workflowStatus) {
    const workflowQuery = String(filters.workflowStatus).trim().toLowerCase();
    filteredRows = filteredRows.filter((row) =>
      [row.workflow.status, row.workflow.label].some(
        (value) => String(value || "").trim().toLowerCase() === workflowQuery
      )
    );
  }
  if (filters.blockingStep) {
    filteredRows = filteredRows.filter((row) =>
      matches(row.workflow.blockingStep, filters.blockingStep)
    );
  }
  if (filters.accountStatus) {
    filteredRows = filteredRows.filter(
      (row) => row.accountStatus === filters.accountStatus.toUpperCase()
    );
  }

  return filteredRows;
};

// Requirement 6: list all GUC students with workflow status derived from
// schedule and request actions, including the step currently blocking progress.
const listStudents = async (filters = {}) => {
  const term = await getCurrentActiveAcademicTerm();
  const students = await Student.find().populate("user", "fullName email accountStatus").sort({ studentId: 1 }).lean();
  const ids = students.map((student) => student._id);
  const [assignments, schedules, swaps, slotChanges, removals, extraHours] = await Promise.all([
    AdvisorAssignment.find({ student: { $in: ids }, status: "ACTIVE" })
      .populate({ path: "advisor", populate: { path: "user", select: "fullName email" } }).lean(),
    term ? Schedule.find({ student: { $in: ids }, academicTerm: term._id }).lean() : [],
    term ? WholeScheduleSwapRequest.find({
      academicTerm: term._id,
      $or: [
        { requester: { $in: ids } },
        { completedByStudent: { $in: ids } },
      ],
    }).sort({ updatedAt: -1 }).lean() : [],
    SlotChangeRequest.find({ student: { $in: ids } }).lean(),
    MandatoryCourseRemovalRequest.find({ student: { $in: ids } }).lean(),
    term ? ExtraHoursRequest.find({ student: { $in: ids }, academicTerm: term._id }).lean() : [],
  ]);
  const byStudent = (records, key = "student") => {
    const map = new Map();
    records.forEach((record) => {
      const id = String(record[key]);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(record);
    });
    return map;
  };
  const assignmentMap = new Map(assignments.map((item) => [String(item.student), item]));
  const scheduleMap = new Map(schedules.map((item) => [String(item.student), item]));
  // Requirements 6 and 122 (E7/E123): the status follows the latest recorded
  // swap action (submit, complete, withdraw, expire or invalidate). updatedAt is
  // not used because background notification jobs also touch old requests.
  const swapActionTime = (swap) => Math.max(...[swap.completedAt, swap.withdrawnAt, swap.expiredAt,
    swap.invalidatedAt, swap.submittedAt, swap.createdAt].map((value) => (value ? new Date(value).getTime() : 0)));
  swaps.sort((left, right) => swapActionTime(right) - swapActionTime(left));
  const swapMap = new Map();
  swaps.forEach((swap) => {
    [swap.requester, swap.completedByStudent].filter(Boolean).forEach((studentId) => {
      const id = String(studentId);
      if (!swapMap.has(id)) swapMap.set(id, swap);
    });
  });

  // Get all active schedule IDs first
  const currentScheduleIds = new Set(schedules.map((schedule) => String(schedule._id)));

  // Filter out slot changes that belong to old/discarded schedules
  const slotMap = byStudent(slotChanges.filter((request) =>
    currentScheduleIds.has(String(request.schedule))
  ));
  const removalMap = byStudent(removals);
  const hoursMap = byStudent(extraHours);
  // Keep both normal and advising students in the directory and derive their
  // displayed workflow from recorded schedule and request state.
  let rows = students.filter((student) => student.user).map((student) => {
    const id = String(student._id);
    const assignment = assignmentMap.get(id);
    const schedule = scheduleMap.get(id);
    const swap = swapMap.get(id);
    const advisorUser = assignment?.advisor?.user;
    const workflow = student.studentType === "ADVISING"
      ? deriveWorkflow({
          schedule,
          pendingSlotChanges: (slotMap.get(id) || []).filter((item) => item.status === "PENDING"),
          pendingRemovals: (removalMap.get(id) || []).filter((item) => item.status === "PENDING"),
          extraHoursRequests: (hoursMap.get(id) || []).filter((item) => item.requestStatus === "OPEN"),
        })
      : deriveNormalWorkflow(schedule, swap);
    if (student.studentType === "ADVISING") {
      workflow.label = workflow.label.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    }
    return {
      id, userId: String(student.user._id), studentId: student.studentId, fullName: student.user.fullName, email: student.user.email,
      studentType: student.studentType, major: student.major, currentSemester: student.currentSemester,
      academicStanding: student.academicStanding, accountStatus: student.user.accountStatus,
      studyGroup: student.studyGroup || (schedule?.studyGroup ? `Group ${schedule.studyGroup}` : null),
      schedule: schedule
        ? {
            scheduleId: String(schedule._id),
            scheduleType: schedule.scheduleType,
            status: schedule.status,
            studyGroup: schedule.studyGroup,
            templateId: schedule.standardScheduleTemplate ? String(schedule.standardScheduleTemplate) : null,
            registeredCreditHours: schedule.registeredCreditHours,
          }
        : null,
      advisor: advisorUser ? { id: String(assignment.advisor._id), fullName: advisorUser.fullName, email: advisorUser.email } : null,
      workflow,
      lastUpdatedAt: [student.updatedAt, assignment?.updatedAt, schedule?.updatedAt, swap?.updatedAt,
        ...(slotMap.get(id) || []).map((item) => item.updatedAt), ...(removalMap.get(id) || []).map((item) => item.updatedAt),
        ...(hoursMap.get(id) || []).map((item) => item.updatedAt)].filter(Boolean).sort((a, b) => b - a)[0] || null,
    };
  });

  rows = searchStudentRows(rows, filters.search);
  rows = filterStudentRows(rows, filters);
  return { academicTerm: term ? { id: String(term._id), academicYear: term.academicYear, season: term.season } : null, count: rows.length, students: rows };
};

// Requirement 9: open a student's summary from a selected directory result.
const getStudentDetails = async (studentId) => {
  const result = await listStudents();
  const student = result.students.find((row) => row.studentId === studentId);
  if (!student) {
    const error = new Error("Student not found.");
    error.statusCode = 404;
    throw error;
  }
  if (student.studentType === "NORMAL") {
    student.bachelorProject = await require("./normalBachelorProjectService").getNormalBachelorProject(studentId);
  }
  return student;
};

// Requirement 10: update only the user account flag; student and workflow
// records remain intact, and loginUser rejects accounts that are inactive.
const updateUserAccountStatus = async (userId, accountStatus, actorUserId) => {
  const previous = await User.findById(userId).select("accountStatus").lean();
  const user = await User.findByIdAndUpdate(
    userId, { $set: { accountStatus } },
    { returnDocument: "after", runValidators: true, select: "fullName email role accountStatus" }
  );
  if (user && previous?.accountStatus !== user.accountStatus) {
    await notifyAffectedUsers({ actorUserId, recipientUserIds: [user._id],
      type: "ACCOUNT_STATUS_CHANGED", title: "Account status changed",
      message: `Your account was ${accountStatus === "ACTIVE" ? "activated" : "deactivated"} by an administrator.` });
  }
  return user;
};

const normalizeAdvisorEmail = (email) => {
  if (typeof email !== "string" || !email.trim()) {
    const error = new Error("Advisor GUC email is required.");
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail.endsWith("@guc.edu.eg")) {
    const error = new Error("A valid GUC advisor email is required.");
    error.statusCode = 400;
    throw error;
  }
  return normalizedEmail;
};

// Requirement 11: validate the GUC advisor email and return the name to display.
const getAdvisorByEmail = async (email) => {
  const normalizedEmail = normalizeAdvisorEmail(email);
  const user = await User.findOne({ email: normalizedEmail, role: "ADVISOR" })
    .select("fullName email")
    .lean();
  if (!user) {
    const error = new Error("Advisor email address not found.");
    error.statusCode = 404;
    throw error;
  }
  return user;
};

// Requirement 14: assign or reassign an active Advisor to an advising student.
// Each change ends the previous assignment and creates a new history record;
// schedules, requests, plans, and all other student records are left untouched.
const assignAdvisorToStudent = async (studentId, email, coordinatorId) => {
  const normalizedEmail = normalizeAdvisorEmail(email);
  const student = await Student.findOne({ studentId, studentType: "ADVISING" })
    .select("_id studentId user")
    .populate("user", "fullName");
  if (!student) {
    throw assignmentError(404, "Advising student not found.");
  }

  const advisorUser = await User.findOne({ email: normalizedEmail, role: "ADVISOR" })
    .select("_id fullName email")
    .lean();
  if (!advisorUser) {
    throw assignmentError(404, "Advisor email address not found.");
  }

  const advisor = await Advisor.findOne({
    user: advisorUser._id,
    advisingSystemStatus: "ACTIVE",
  }).select("_id").lean();
  if (!advisor) {
    throw assignmentError(409, "The advisor must be an active member of the advising system.");
  }

  // Keep ending the old assignment and creating the replacement atomic so the
  // student never loses assignment history or ends up with two active advisors.
  const session = await AdvisorAssignment.startSession();
  let assignmentId;
  let isNewAssignment = false;
  let previousAdvisorId = null;
  try {
    await session.withTransaction(async () => {
      const currentAssignment = await AdvisorAssignment.findOne({
        student: student._id,
        status: "ACTIVE",
      }).session(session);

      // Re-selecting the current Advisor is a no-op, so it does not add a false
      // reassignment event to the student's advisor history.
      if (currentAssignment && String(currentAssignment.advisor) === String(advisor._id)) {
        assignmentId = currentAssignment._id;
        return;
      }

      if (currentAssignment) {
        previousAdvisorId = currentAssignment.advisor;
        const endedAt = new Date();
        const endResult = await AdvisorAssignment.updateOne(
          { _id: currentAssignment._id, status: "ACTIVE" },
          { $set: { status: "ENDED", endedAt, endedBy: coordinatorId } },
          { session }
        );
        if (endResult.modifiedCount !== 1) {
          throw assignmentError(409, "The student's advisor assignment changed. Refresh and try again.");
        }
      }

      const newAssignment = new AdvisorAssignment({
        student: student._id,
        advisor: advisor._id,
        assignedBy: coordinatorId,
      });
      await newAssignment.save({ session });
      assignmentId = newAssignment._id;
      isNewAssignment = true;
    });
  } finally {
    await session.endSession();
  }

  // Requirement 119: Advisor receives notification when assigned an advising student.
  if (isNewAssignment) {
    try {
      await notifyAdvisorOnStudentAssignment({
        advisorUserId: advisorUser._id,
        studentId: student.studentId,
        studentName: student.user?.fullName,
        studentObjectId: student._id,
      });
    } catch (notifErr) {
      console.error("Failed to dispatch advisor assignment notification:", notifErr);
    }
    try {
      const previousAdvisor = previousAdvisorId
        ? await Advisor.findById(previousAdvisorId).select("user").lean() : null;
      await notifyAffectedUsers({ actorUserId: coordinatorId,
        recipientUserIds: [student.user?._id || student.user, previousAdvisor?.user],
        type: "ADVISOR_ASSIGNMENT_CHANGED", title: "Advisor assignment changed",
        message: `The advisor assigned to student ${student.studentId} is now ${advisorUser.fullName}.`,
        relatedEntity: { entityType: "Student", entityId: student._id } });
    } catch (error) { console.error("Failed to announce advisor reassignment:", error); }
  }

  return {
    studentId: student.studentId,
    advisor: {
      id: String(advisor._id),
      fullName: advisorUser.fullName,
      email: advisorUser.email,
      assignedAt: (await AdvisorAssignment.findById(assignmentId).select("assignedAt").lean())?.assignedAt,
    },
  };
};

// Requirements 11-12: soft removal preserves prior assignments and schedule activities.
const updateAdvisorMembership = async (email, action, actorId) => {
  const normalizedEmail = normalizeAdvisorEmail(email);
  const user = await User.findOne({ email: normalizedEmail, role: "ADVISOR" });
  if (!user) {
    const error = new Error("Advisor email address not found.");
    error.statusCode = 404;
    throw error;
  }

  let advisor = await Advisor.findOne({ user: user._id });
  let membershipChanged = false;
  if (action === "add") {
    if (advisor?.advisingSystemStatus === "ACTIVE") {
      throw assignmentError(409, "The advisor is already in the advising system.");
    }
    if (advisor) {
      membershipChanged = advisor.advisingSystemStatus !== "ACTIVE";
      advisor.advisingSystemStatus = "ACTIVE";
      advisor.addedAt = new Date();
      advisor.addedBy = actorId;
      advisor.removedAt = undefined;
      advisor.removedBy = undefined;
      await advisor.save();
    } else {
      advisor = await Advisor.create({ user: user._id, addedBy: actorId });
      membershipChanged = true;
    }
  } else {
    if (!advisor || advisor.advisingSystemStatus === "REMOVED") {
      const error = new Error("Advisor is not currently in the advising system.");
      error.statusCode = 404;
      throw error;
    }
    advisor.advisingSystemStatus = "REMOVED";
    advisor.removedAt = new Date();
    advisor.removedBy = actorId;
    await advisor.save();
    membershipChanged = true;
  }

  // Requirement 13: notify the Advisor after their membership has changed.
  if (membershipChanged) {
    await sendAdvisorMembershipNotification(user.email, action);
    await notifyAffectedUsers({ actorUserId: actorId, recipientUserIds: [user._id],
      type: "ADVISOR_MEMBERSHIP_CHANGED", title: "Advising membership changed",
      message: `You were ${action === "add" ? "added to" : "removed from"} the advising system.` });
    try {
      const assignments = await AdvisorAssignment.find({ advisor: advisor._id, status: "ACTIVE" }).select("student").lean();
      const students = assignments.length ? await Student.find({ _id: { $in: assignments.map((item) => item.student) } }).select("user").lean() : [];
      await notifyAffectedUsers({ actorUserId: actorId, recipientUserIds: students.map((student) => student.user),
        type: "ASSIGNED_ADVISOR_MEMBERSHIP_CHANGED", title: "Assigned advisor status changed",
        message: `${user.fullName} was ${action === "add" ? "added to" : "removed from"} the advising system.` });
    } catch (error) { console.error("Failed to announce assigned advisor membership change:", error); }
  }

  return {
    fullName: user.fullName,
    email: user.email,
    advisingSystemStatus: advisor.advisingSystemStatus,
  };
};

const getUserByEmail = async (email) => {
  const user = await User.findOne({ email }).select("username fullName email role accountStatus").lean();
  if (!user) throw assignmentError(404, "No user found with that GUC email.");
  return user;
};

module.exports = {
  getUserByEmail,
  listStudents,
  getStudentDetails,
  updateUserAccountStatus,
  getAdvisorByEmail,
  assignAdvisorToStudent,
  updateAdvisorMembership,
};
