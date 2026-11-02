const Schedule = require("../models/Schedule");
const WholeScheduleSwapRequest = require("../models/WholeScheduleSwapRequest");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { listStudents } = require("./coordinatorStudentService");

// Requirement 122: request types shown on the Coordinator's pending-work
// dashboard. Completed group swaps are listed too, though they await nothing.
const REQUEST_TYPES = {
  GROUP_SWAP_OPEN: { label: "Open group swaps", waitingOn: "STUDENT", awaiting: true, studentType: "NORMAL" },
  GROUP_SWAP_COMPLETED: { label: "Completed group swaps", waitingOn: null, awaiting: false, studentType: "NORMAL" },
  SLOT_CHANGE: { label: "Slot-change requests", waitingOn: "ADVISOR", awaiting: true, studentType: "ADVISING" },
  MANDATORY_REMOVAL: { label: "Mandatory-course removal requests", waitingOn: "COORDINATOR", awaiting: true, studentType: "ADVISING" },
  EXTRA_HOURS_APPROVAL: { label: "Extra-hours approvals", waitingOn: "COORDINATOR", awaiting: true, studentType: "ADVISING" },
  PAYMENT_CHOICE: { label: "Extra-hours payment choices", waitingOn: "STUDENT", awaiting: true, studentType: "ADVISING" },
};
const STUDENT_TYPES = { NORMAL: "Normal students", ADVISING: "Advising students" };

const codeOf = (course) => course?.code || "Unknown course";

// Each request that is awaiting action (plus completed swaps), linked to its
// student, using the same current-term scoping as the Requirement 6 statuses.
const loadRequests = async (term) => {
  if (!term) return [];
  const [swaps, schedules, slotChanges, removals, extraHours] = await Promise.all([
    WholeScheduleSwapRequest.find({ academicTerm: term._id, status: { $in: ["OPEN", "COMPLETED"] } }).lean(),
    Schedule.find({ academicTerm: term._id }).select("_id").lean(),
    SlotChangeRequest.find({ status: "PENDING" }).populate("course", "code").lean(),
    MandatoryCourseRemovalRequest.find({ status: "PENDING" }).populate("course", "code").lean(),
    ExtraHoursRequest.find({
      academicTerm: term._id,
      requestStatus: "OPEN",
      $or: [{ decisionStatus: "PENDING" }, { decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE" }],
    }).lean(),
  ]);
  const currentSchedules = new Set(schedules.map((schedule) => String(schedule._id)));
  const requests = [];
  for (const swap of swaps) {
    const open = swap.status === "OPEN";
    requests.push({
      id: String(swap._id), type: open ? "GROUP_SWAP_OPEN" : "GROUP_SWAP_COMPLETED",
      student: String(swap.requester),
      detail: open
        ? `From group ${swap.currentGroupNumber} to group ${swap.desiredGroupNumbers.join(" or ")}`
        : `Group ${swap.currentGroupNumber} swapped to group ${swap.resultingGroupNumber ?? "—"}`,
      date: open ? swap.submittedAt : swap.completedAt || swap.updatedAt,
    });
  }
  for (const request of slotChanges) {
    if (!currentSchedules.has(String(request.schedule))) continue;
    requests.push({ id: String(request._id), type: "SLOT_CHANGE", student: String(request.student),
      detail: `${codeOf(request.course)} ${request.componentType.toLowerCase()} group ${request.currentSlot?.groupNumber ?? "—"}`,
      date: request.submittedAt });
  }
  for (const request of removals) {
    requests.push({ id: String(request._id), type: "MANDATORY_REMOVAL", student: String(request.student),
      detail: `Remove ${codeOf(request.course)}`, date: request.submittedAt || request.createdAt });
  }
  for (const request of extraHours) {
    const awaitingDecision = request.decisionStatus === "PENDING";
    requests.push({ id: String(request._id), type: awaitingDecision ? "EXTRA_HOURS_APPROVAL" : "PAYMENT_CHOICE",
      student: String(request.student),
      detail: `${request.totalRequestedHours} extra hour${request.totalRequestedHours === 1 ? "" : "s"}` +
        (awaitingDecision ? "" : ` · EGP ${request.totalCost}`),
      date: awaitingDecision ? request.submittedAt || request.createdAt : request.decidedAt || request.updatedAt });
  }
  return requests;
};

const countBy = (items, keyOf) => items.reduce((counts, item) => {
  const key = keyOf(item);
  counts[key] = (counts[key] || 0) + 1;
  return counts;
}, {});

// Requirement 122: every student's derived workflow status and blocking step
// with the requests awaiting action, grouped by student type, request type and
// Advisor. Read-only: statuses come only from recorded actions.
const getPendingWorkDashboard = async () => {
  const [{ academicTerm, students }, term] = await Promise.all([listStudents(), getCurrentActiveAcademicTerm()]);
  const rowById = new Map(students.map((row) => [row.id, row]));
  const requests = (await loadRequests(term)).filter((request) => rowById.has(request.student));
  const requestsByStudent = new Map();
  for (const request of requests) {
    if (!requestsByStudent.has(request.student)) requestsByStudent.set(request.student, []);
    requestsByStudent.get(request.student).push(request);
  }

  const rows = students.map((row) => {
    const own = requestsByStudent.get(row.id) || [];
    const awaiting = own.filter((request) => REQUEST_TYPES[request.type].awaiting);
    return {
      id: row.id,
      studentId: row.studentId,
      fullName: row.fullName,
      email: row.email,
      studentType: row.studentType,
      major: row.major,
      accountStatus: row.accountStatus,
      advisor: row.advisor,
      workflow: row.workflow,
      lastUpdatedAt: row.lastUpdatedAt,
      requestsAwaitingAction: Object.entries(countBy(awaiting, (request) => request.type)).map(([type, count]) => ({
        type, label: REQUEST_TYPES[type].label, waitingOn: REQUEST_TYPES[type].waitingOn, count,
      })),
      hasPendingWork: Boolean(row.workflow.blockingStep) || awaiting.length > 0,
    };
  });

  const summarize = (members) => ({
    studentCount: members.length,
    withPendingWork: members.filter((row) => row.hasPendingWork).length,
    requestsAwaitingAction: members.reduce((total, row) =>
      total + row.requestsAwaitingAction.reduce((sum, item) => sum + item.count, 0), 0),
    statusCounts: countBy(members, (row) => row.workflow.label),
    studentIds: members.map((row) => row.id),
  });

  const byStudentType = Object.entries(STUDENT_TYPES).map(([key, label]) => ({
    key, label, ...summarize(rows.filter((row) => row.studentType === key)),
  }));

  const byRequestType = Object.entries(REQUEST_TYPES).map(([key, type]) => {
    const items = requests.filter((request) => request.type === key)
      .sort((left, right) => new Date(left.date || 0) - new Date(right.date || 0))
      .map((request) => ({ id: request.id, studentRowId: request.student, detail: request.detail, date: request.date || null }));
    return { key, label: type.label, waitingOn: type.waitingOn, awaitingAction: type.awaiting,
      studentType: type.studentType, count: items.length, requests: items };
  });

  // Advisors are assigned to advising students only.
  const advisingRows = rows.filter((row) => row.studentType === "ADVISING");
  const advisorGroups = new Map();
  for (const row of advisingRows) {
    const key = row.advisor?.id || "UNASSIGNED";
    if (!advisorGroups.has(key)) advisorGroups.set(key, { advisor: row.advisor, members: [] });
    advisorGroups.get(key).members.push(row);
  }
  const byAdvisor = [...advisorGroups.entries()]
    .map(([key, group]) => ({ key, advisor: group.advisor, label: group.advisor ? group.advisor.fullName : "No assigned Advisor",
      ...summarize(group.members) }))
    .sort((left, right) => (left.key === "UNASSIGNED") - (right.key === "UNASSIGNED") || left.label.localeCompare(right.label));

  return {
    academicTerm,
    generatedAt: new Date(),
    summary: {
      ...summarize(rows),
      waitingOn: countBy(rows.filter((row) => row.workflow.waitingOn), (row) => row.workflow.waitingOn),
    },
    students: rows,
    groups: { byStudentType, byRequestType, byAdvisor },
  };
};

module.exports = { REQUEST_TYPES, getPendingWorkDashboard };
