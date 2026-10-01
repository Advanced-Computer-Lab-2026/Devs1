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
    : { status: "Schedule Assigned", label: "Schedule Assigned", blockingStep: "Coordinator to assign a schedule", waitingOn: "COORDINATOR" };
};

const matches = (value, query) => String(value || "").toLowerCase().includes(query);

// Requirements 6-9: one current-term student index supports list, search,
// filters, and selecting a student detail record.
const listStudents = async (filters = {}) => {
  const term = await getCurrentActiveAcademicTerm();
  const students = await Student.find().populate("user", "fullName email accountStatus role").sort({ studentId: 1 }).lean();
  const ids = students.map((student) => student._id);
  const [assignments, schedules, swaps, slotChanges, removals, extraHours] = await Promise.all([
    AdvisorAssignment.find({ student: { $in: ids }, status: "ACTIVE" })
      .populate({ path: "advisor", populate: { path: "user", select: "fullName email" } }).lean(),
    term ? Schedule.find({ student: { $in: ids }, academicTerm: term._id }).lean() : [],
    term ? WholeScheduleSwapRequest.find({ requester: { $in: ids }, academicTerm: term._id }).sort({ updatedAt: -1 }).lean() : [],
    SlotChangeRequest.find({ student: { $in: ids }, status: "PENDING" }).lean(),
    MandatoryCourseRemovalRequest.find({ student: { $in: ids }, status: "PENDING" }).lean(),
    term ? ExtraHoursRequest.find({ student: { $in: ids }, academicTerm: term._id, requestStatus: "OPEN" }).lean() : [],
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
  const swapMap = byStudent(swaps, "requester");
  const slotMap = byStudent(slotChanges);
  const removalMap = byStudent(removals);
  const hoursMap = byStudent(extraHours);
  const query = String(filters.search || "").trim().toLowerCase();

  let rows = students.filter((student) => student.user).map((student) => {
    const id = String(student._id);
    const assignment = assignmentMap.get(id);
    const schedule = scheduleMap.get(id);
    const swap = (swapMap.get(id) || [])[0];
    const advisorUser = assignment?.advisor?.user;
    const workflow = student.studentType === "ADVISING"
      ? deriveWorkflow({ schedule, pendingSlotChanges: slotMap.get(id), pendingRemovals: removalMap.get(id), extraHoursRequests: hoursMap.get(id) })
      : deriveNormalWorkflow(schedule, swap);
    if (student.studentType === "ADVISING") {
      workflow.label = workflow.label.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    }
    return {
      id, userId: String(student.user._id), studentId: student.studentId, fullName: student.user.fullName, email: student.user.email,
      studentType: student.studentType, major: student.major, currentSemester: student.currentSemester,
      academicStanding: student.academicStanding, accountStatus: student.user.accountStatus,
      enrollmentStatus: student.enrollmentStatus,
      advisor: advisorUser ? { id: String(assignment.advisor._id), fullName: advisorUser.fullName, email: advisorUser.email } : null,
      workflow,
      lastUpdatedAt: [student.createdAt, assignment?.updatedAt, schedule?.updatedAt, swap?.updatedAt,
        ...(slotMap.get(id) || []).map((item) => item.updatedAt), ...(removalMap.get(id) || []).map((item) => item.updatedAt),
        ...(hoursMap.get(id) || []).map((item) => item.updatedAt)].filter(Boolean).sort((a, b) => b - a)[0] || null,
    };
  });

  if (query) rows = rows.filter((row) => matches(row.studentId, query) || matches(row.fullName, query) || matches(row.email, query));
  if (filters.studentType) rows = rows.filter((row) => row.studentType === filters.studentType.toUpperCase());
  if (filters.advisor) rows = rows.filter((row) => row.advisor && [row.advisor.id, row.advisor.email.toLowerCase(), row.advisor.fullName.toLowerCase()].includes(String(filters.advisor).toLowerCase()));
  if (filters.major) rows = rows.filter((row) => row.major === filters.major.toUpperCase());
  if (filters.currentSemester) rows = rows.filter((row) => row.currentSemester === Number(filters.currentSemester));
  if (filters.academicStanding) rows = rows.filter((row) => row.academicStanding === filters.academicStanding.toUpperCase());
  if (filters.workflowStatus) rows = rows.filter((row) => [row.workflow.status, row.workflow.label].some((value) => String(value || "").toLowerCase() === filters.workflowStatus.toLowerCase()));
  if (filters.blockingStep) rows = rows.filter((row) => matches(row.workflow.blockingStep, filters.blockingStep));
  if (filters.accountStatus) rows = rows.filter((row) => row.accountStatus === filters.accountStatus.toUpperCase());
  return { academicTerm: term ? { id: String(term._id), academicYear: term.academicYear, season: term.season } : null, count: rows.length, students: rows };
};

const getStudentDetails = async (studentId) => {
  const result = await listStudents();
  const student = result.students.find((row) => row.studentId === studentId);
  if (!student) {
    const error = new Error("Student not found."); error.statusCode = 404; throw error;
  }
  return student;
};

// Requirement 11: validate the advisor's GUC email and return the name for confirmation.
const getAdvisorByEmail = async (email) => {
  if (typeof email !== "string" || !email.trim()) { const error = new Error("Advisor GUC email is required."); error.statusCode = 400; throw error; }
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail.endsWith("@guc.edu.eg")) { const error = new Error("A valid GUC advisor email is required."); error.statusCode = 400; throw error; }
  const user = await User.findOne({ email: normalizedEmail, role: "ADVISOR" }).select("fullName email").lean();
  if (!user) { const error = new Error("Advisor email address not found."); error.statusCode = 404; throw error; }
  return user;
};

// Requirements 11-12: membership is soft-removed so prior assignment history remains intact.
const updateAdvisorMembership = async (email, action, actorId) => {
  if (typeof email !== "string" || !email.trim()) { const error = new Error("Advisor GUC email is required."); error.statusCode = 400; throw error; }
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail.endsWith("@guc.edu.eg")) { const error = new Error("A valid GUC advisor email is required."); error.statusCode = 400; throw error; }
  const user = await User.findOne({ email: normalizedEmail, role: "ADVISOR" });
  if (!user) { const error = new Error("Advisor email address not found."); error.statusCode = 404; throw error; }
  let advisor = await Advisor.findOne({ user: user._id });
  if (action === "add") {
    if (advisor) {
      advisor.advisingSystemStatus = "ACTIVE";
      advisor.addedAt = new Date(); advisor.addedBy = actorId;
      advisor.removedAt = undefined; advisor.removedBy = undefined;
      await advisor.save();
    } else {
      advisor = await Advisor.create({ user: user._id, addedBy: actorId });
    }
  } else {
    if (!advisor || advisor.advisingSystemStatus === "REMOVED") { const error = new Error("Advisor is not currently in the advising system."); error.statusCode = 404; throw error; }
    advisor.advisingSystemStatus = "REMOVED"; advisor.removedAt = new Date(); advisor.removedBy = actorId;
    await advisor.save();
  }
  return { fullName: user.fullName, email: user.email, advisingSystemStatus: advisor.advisingSystemStatus };
};

module.exports = { listStudents, getStudentDetails, getAdvisorByEmail, updateAdvisorMembership };
