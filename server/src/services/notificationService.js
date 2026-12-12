const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Advisor = require("../models/Advisor");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Student = require("../models/Student");
const Course = require("../models/Course");
const User = require("../models/User");
const WholeScheduleSwapRequest = require("../models/WholeScheduleSwapRequest");
const scheduleOptionLabel = require("./swapOptionLabel");

const swapNotificationTypes = new Set(["SWAP_REQUEST_OPEN", "SWAP_REQUEST_RECEIVED", "SWAP_REQUEST_COMPLETED"]);
const deadlineNotificationTypes = new Set([
  "ACADEMIC_TERM_DEADLINE_CHANGED", "ADVISING_DEADLINE_REMINDER_1_DAY",
  "ADVISING_DEADLINE_REMINDER_3_DAYS", "SWAP_REQUEST_EXPIRED",
]);
const legacyMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];
const legacyDeadline = /\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec) (\d{4}), (\d{1,2}:\d{2})\s?(am|pm)\b/gi;

const formatDeadlineNotification = (notification) => {
  if (!deadlineNotificationTypes.has(notification.type)) return notification;
  const message = notification.message.replace(legacyDeadline, (_, day, month, year, time, period) => {
    const monthIndex = legacyMonths.findIndex((name) => name.slice(0, 3).toLowerCase() === month.slice(0, 3).toLowerCase());
    return `${day.padStart(2, "0")}/${String(monthIndex + 1).padStart(2, "0")}/${year}, ${time} ${period.toUpperCase()}`;
  });
  return message === notification.message ? notification : { ...notification.toObject(), message };
};

const describeSwapNotification = (notification, request, studentId) => {
  if (!request) return notification;
  const source = scheduleOptionLabel(request.currentScheduleSnapshot, request.currentGroupNumber);
  const destinations = request.desiredScheduleSnapshots?.length
    ? request.desiredScheduleSnapshots.map((option) => scheduleOptionLabel(option.entries, option.groupNumber))
    : request.desiredGroupNumbers.map((group) => `Lecture ${group}`);
  let message;
  if (notification.type === "SWAP_REQUEST_OPEN") {
    if (String(request.requester) !== studentId) return notification;
    message = `Your schedule swap request from ${source} to ${destinations.join(" or ")} is now open.`;
  } else if (notification.type === "SWAP_REQUEST_RECEIVED") {
    message = `A new whole-schedule swap request selected ${destinations.join(" or ")} and is available to complete.`;
  } else if (notification.type === "SWAP_REQUEST_COMPLETED") {
    const requester = String(request.requester) === studentId;
    const completer = String(request.completedByStudent || "") === studentId;
    if (!requester && !completer) return notification;
    const resulting = scheduleOptionLabel(request.resultingScheduleSnapshot, request.resultingGroupNumber);
    message = `Your whole-schedule swap was completed. Your schedule changed from ${requester ? source : resulting} to ${requester ? resulting : source}.`;
  }
  return message ? { ...(typeof notification.toObject === "function" ? notification.toObject() : notification), message } : notification;
};

const enrichSwapNotifications = async (notifications, userId) => {
  const related = notifications.filter((notification) => swapNotificationTypes.has(notification.type) &&
    notification.relatedEntity?.entityType === "WholeScheduleSwapRequest" && notification.relatedEntity.entityId);
  if (!related.length) return notifications;
  const [student, requests] = await Promise.all([
    Student.findOne({ user: userId }).select("_id").lean(),
    WholeScheduleSwapRequest.find({ _id: { $in: related.map((notification) => notification.relatedEntity.entityId) } }).lean(),
  ]);
  if (!student) return notifications;
  const requestById = new Map(requests.map((request) => [String(request._id), request]));
  return notifications.map((notification) => describeSwapNotification(
    notification, requestById.get(String(notification.relatedEntity?.entityId)), String(student._id)
  ));
};

const getMyNotifications = async (userId) => {
  const notifications = await Notification.find({
    recipient: userId,
    channels: "IN_APP",
  }).sort({ createdAt: -1 });
  return enrichSwapNotifications(notifications.map(formatDeadlineNotification), userId);
};

const markNotificationAsRead = async (userId, notificationId) => {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    const error = new Error("Invalid notification ID.");
    error.statusCode = 400;
    throw error;
  }
  const notification = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      recipient: userId,
      channels: "IN_APP",
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    },
    {
      returnDocument: "after",
    }
  );

  if (!notification) {
    const error = new Error("Notification not found.");
    error.statusCode = 404;
    throw error;
  }

  return (await enrichSwapNotifications([formatDeadlineNotification(notification)], userId))[0];
};

const markAllNotificationsAsRead = async (userId) => {
  const now = new Date();
  const result = await Notification.updateMany(
    {
      recipient: userId,
      channels: "IN_APP",
      isRead: false,
    },
    {
      $set: {
        isRead: true,
        readAt: now,
      },
    }
  );
  return { updatedCount: result.modifiedCount || 0, readAt: now };
};

const createNotification = async ({
  recipient,
  type,
  title,
  message,
  channels = ["IN_APP"],
  relatedEntity,
}) => {
  if (!recipient || !type || !title || !message) {
    return null;
  }

  return Notification.create({
    recipient,
    type,
    title,
    message,
    channels,
    relatedEntity,
  });
};

// Notification delivery is supplemental to the completed business operation.
// Recipients always come from persisted relationships, never request bodies.
const notifyAffectedUsers = async ({ actorUserId, recipientUserIds, type, title, message, relatedEntity }) => {
  const actor = String(actorUserId || "");
  const recipients = [...new Set((recipientUserIds || []).filter(Boolean).map(String))]
    .filter((id) => id !== actor && mongoose.Types.ObjectId.isValid(id));
  if (!recipients.length) return [];
  const delivered = [];
  for (let index = 0; index < recipients.length; index += 50) {
    const batch = recipients.slice(index, index + 50);
    const results = await Promise.allSettled(batch.map((recipient) => createNotification({
      recipient, type, title, message, relatedEntity,
    })));
    for (const result of results) {
      if (result.status === "rejected") console.error("Failed to deliver stakeholder notification:", result.reason);
      else delivered.push(result.value);
    }
  }
  return delivered;
};

const notifyRequestAdvisor = async ({ actorUserId, requestId, type, title, message }) => {
  try {
    const request = await ExtraHoursRequest.findById(requestId).select("requestingAdvisor").lean();
    if (!request?.requestingAdvisor) return [];
    const advisor = await Advisor.findById(request.requestingAdvisor).select("user").lean();
    return notifyAffectedUsers({ actorUserId, recipientUserIds: [advisor?.user], type, title, message,
      relatedEntity: { entityType: "ExtraHoursRequest", entityId: requestId } });
  } catch (error) {
    console.error("Failed to announce extra-hours request update to advisor:", error);
    return [];
  }
};

const notifyAssignedAdvisorOnScheduleChange = async ({ actorUserId, studentObjectId, scheduleId, type, title, message }) => {
  try {
    const assignment = await AdvisorAssignment.findOne({ student: studentObjectId, status: "ACTIVE" })
      .populate({ path: "advisor", select: "user" });
    return notifyAffectedUsers({ actorUserId, recipientUserIds: [assignment?.advisor?.user],
      type, title, message, relatedEntity: { entityType: "Schedule", entityId: scheduleId } });
  } catch (error) {
    console.error("Failed to announce advising schedule change to advisor:", error);
    return [];
  }
};

/**
 * Requirement 119: Advisor receives notification when assigned an advising student.
 */
const notifyAdvisorOnStudentAssignment = async ({
  advisorUserId,
  studentId,
  studentName,
  studentObjectId,
}) => {
  if (!advisorUserId) return null;

  const displayName = studentName ? ` (${studentName})` : "";
  return createNotification({
    recipient: advisorUserId,
    type: "ADVISOR_STUDENT_ASSIGNED",
    title: "New Advising Student Assigned",
    message: `You have been assigned to advise student ${studentId}${displayName}.`,
    channels: ["IN_APP"],
    relatedEntity: studentObjectId
      ? { entityType: "Student", entityId: studentObjectId }
      : undefined,
  });
};

/**
 * Requirement 119: Advisor receives notification when an assigned student submits a slot-change request.
 */
const notifyAdvisorOnSlotChangeSubmission = async ({
  studentObjectId,
  requestId,
  courseId,
  courseCode,
}) => {
  if (!studentObjectId) return null;

  const [assignment, studentDoc, courseDoc] = await Promise.all([
    AdvisorAssignment.findOne({
      student: studentObjectId,
      status: "ACTIVE",
    }).populate({
      path: "advisor",
      select: "user",
      populate: { path: "user", select: "_id" },
    }),
    Student.findById(studentObjectId).select("studentId user").populate("user", "fullName").lean(),
    courseCode ? null : Course.findById(courseId).select("code").lean(),
  ]);

  const advisorUserId = assignment?.advisor?.user?._id;
  if (!advisorUserId) {
    return null; // student currently has no active advisor assigned
  }

  const sid = studentDoc?.studentId || "Advisee";
  const sname = studentDoc?.user?.fullName ? ` (${studentDoc.user.fullName})` : "";
  const code = courseCode || courseDoc?.code || "a course";

  return createNotification({
    recipient: advisorUserId,
    type: "SLOT_CHANGE_SUBMITTED",
    title: "Slot-Change Request Submitted",
    message: `Student ${sid}${sname} submitted a slot-change request for ${code}.`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "SlotChangeRequest", entityId: requestId }
      : undefined,
  });
};

/**
 * Requirement 119: Advisor receives notification when an assigned student withdraws a slot-change request.
 */
const notifyAdvisorOnSlotChangeWithdrawal = async ({
  studentObjectId,
  requestId,
  courseId,
  courseCode,
}) => {
  if (!studentObjectId) return null;

  const [assignment, studentDoc, courseDoc] = await Promise.all([
    AdvisorAssignment.findOne({
      student: studentObjectId,
      status: "ACTIVE",
    }).populate({
      path: "advisor",
      select: "user",
      populate: { path: "user", select: "_id" },
    }),
    Student.findById(studentObjectId).select("studentId user").populate("user", "fullName").lean(),
    courseCode ? null : Course.findById(courseId).select("code").lean(),
  ]);

  const advisorUserId = assignment?.advisor?.user?._id;
  if (!advisorUserId) {
    return null; // student currently has no active advisor assigned
  }

  const sid = studentDoc?.studentId || "Advisee";
  const sname = studentDoc?.user?.fullName ? ` (${studentDoc.user.fullName})` : "";
  const code = courseCode || courseDoc?.code || "a course";

  return createNotification({
    recipient: advisorUserId,
    type: "SLOT_CHANGE_WITHDRAWN",
    title: "Slot-Change Request Withdrawn",
    message: `Student ${sid}${sname} withdrew their slot-change request for ${code}.`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "SlotChangeRequest", entityId: requestId }
      : undefined,
  });
};

/**
 * Requirement 120: Coordinator receives notifications when a graduation plan is submitted,
 * or when an exit-exam, mandatory-course removal, extra-hours or financial-reversal request requires action.
 */
const notifyCoordinatorsOnActionRequired = async ({
  type,
  title,
  message,
  relatedEntity,
}) => {
  const coordinators = await User.find({
    role: "COORDINATOR",
    accountStatus: "ACTIVE",
  })
    .select("_id")
    .lean();

  if (!coordinators || coordinators.length === 0) {
    return [];
  }

  const notifications = await Promise.all(
    coordinators.map((coord) =>
      createNotification({
        recipient: coord._id,
        type,
        title,
        message,
        channels: ["IN_APP"],
        relatedEntity,
      })
    )
  );

  return notifications.filter(Boolean);
};

const notifyCoordinatorsOnGraduationPlanSubmission = async ({
  studentId,
  studentName,
  planId,
}) => {
  const nameStr = studentName ? ` (${studentName})` : "";
  return notifyCoordinatorsOnActionRequired({
    type: "GRADUATION_PLAN_SUBMITTED",
    title: "Graduation Plan Submitted",
    message: `A graduation plan was submitted for student ${studentId}${nameStr} and is awaiting Coordinator review.`,
    relatedEntity: planId
      ? { entityType: "GraduationPlan", entityId: planId }
      : undefined,
  });
};

const notifyCoordinatorsOnExitExamRequest = async ({
  studentId,
  studentName,
  courseCode,
  requestId,
}) => {
  const nameStr = studentName ? ` (${studentName})` : "";
  const courseStr = courseCode ? ` (${courseCode})` : "";
  return notifyCoordinatorsOnActionRequired({
    type: "EXIT_EXAM_REQUEST_ACTION_REQUIRED",
    title: "Exit-Exam Request Requires Action",
    message: `An exit-exam request was submitted for student ${studentId}${nameStr}${courseStr} and requires action.`,
    relatedEntity: requestId
      ? { entityType: "ExitExamRequest", entityId: requestId }
      : undefined,
  });
};

const notifyCoordinatorsOnMandatoryCourseRemoval = async ({
  studentId,
  studentName,
  courseCode,
  requestId,
}) => {
  const nameStr = studentName ? ` (${studentName})` : "";
  const courseStr = courseCode ? ` (${courseCode})` : "";
  return notifyCoordinatorsOnActionRequired({
    type: "MANDATORY_COURSE_REMOVAL_ACTION_REQUIRED",
    title: "Mandatory-Course Removal Requires Action",
    message: `A mandatory-course removal request was submitted for student ${studentId}${nameStr}${courseStr} and requires action.`,
    relatedEntity: requestId
      ? { entityType: "MandatoryCourseRemovalRequest", entityId: requestId }
      : undefined,
  });
};

const notifyCoordinatorsOnExtraHoursRequest = async ({
  studentId,
  studentName,
  requestId,
}) => {
  const nameStr = studentName ? ` (${studentName})` : "";
  return notifyCoordinatorsOnActionRequired({
    type: "EXTRA_HOURS_REQUEST_ACTION_REQUIRED",
    title: "Extra-Hours Request Requires Action",
    message: `An extra-hours request was submitted for student ${studentId}${nameStr} and requires action.`,
    relatedEntity: requestId
      ? { entityType: "ExtraHoursRequest", entityId: requestId }
      : undefined,
  });
};

const notifyCoordinatorsOnFinancialReversal = async ({
  studentId,
  studentName,
  recordId,
}) => {
  const nameStr = studentName ? ` (${studentName})` : "";
  return notifyCoordinatorsOnActionRequired({
    type: "FINANCIAL_REVERSAL_ACTION_REQUIRED",
    title: "Financial Reversal Requires Action",
    message: `A financial reversal request was submitted for student ${studentId}${nameStr} and requires action.`,
    relatedEntity: recordId
      ? { entityType: "FinancialRecord", entityId: recordId }
      : undefined,
  });
};

/**
 * Requirement 117: Resolve valid active student user recipient
 * Only events relevant to the student's type and own requests are sent.
 */
const resolveStudentRecipient = async ({
  studentUserId,
  studentObjectId,
  studentId,
  requiredStudentType,
}) => {
  let recipientUserId = studentUserId;
  if (!recipientUserId && (studentObjectId || studentId)) {
    const query = studentObjectId ? { _id: studentObjectId } : { studentId };
    const student = await Student.findOne(query).select("user studentType").lean();
    if (!student) return null;
    if (requiredStudentType && student.studentType !== requiredStudentType) {
      return null;
    }
    recipientUserId = student.user;
  }
  if (!recipientUserId) return null;

  const user = await User.findById(recipientUserId).select("role accountStatus").lean();
  if (!user || user.role !== "STUDENT" || user.accountStatus !== "ACTIVE") {
    return null;
  }
  return user._id;
};

/**
 * Requirement 117: Student receives notification when a group schedule swap request is opened.
 */
const notifyStudentOnOpenSwap = async ({
  studentUserId,
  studentObjectId,
  studentId,
  requestId,
  groupNumber,
  desiredGroups = [],
  sourceOptionLabel,
  desiredOptionLabels = [],
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "NORMAL",
  });
  if (!recipient) return null;

  const desiredStr = Array.isArray(desiredGroups) ? desiredGroups.join(", ") : desiredGroups;
  return createNotification({
    recipient,
    type: "SWAP_REQUEST_OPEN",
    title: "Schedule Swap Request Opened",
    message: `Your schedule swap request from ${sourceOptionLabel || `Lecture ${groupNumber}`} to ${desiredOptionLabels.length ? desiredOptionLabels.join(" or ") : `lecture(s) ${desiredStr}`} is now open.`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "WholeScheduleSwapRequest", entityId: requestId }
      : undefined,
  });
};

/**
 * Requirement 117: Student receives notification when a group schedule swap is completed.
 */
const notifyStudentOnCompletedSwap = async ({
  studentUserId,
  studentObjectId,
  studentId,
  oldGroupNumber,
  newGroupNumber,
  requestId,
  oldOptionLabel,
  newOptionLabel,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "NORMAL",
  });
  if (!recipient) return null;

  return createNotification({
    recipient,
    type: "SWAP_REQUEST_COMPLETED",
    title: "Schedule Swap Completed",
    message: `Your whole-schedule swap was completed. Your schedule changed from ${oldOptionLabel || `Lecture ${oldGroupNumber}`} to ${newOptionLabel || `Lecture ${newGroupNumber}`}.`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "WholeScheduleSwapRequest", entityId: requestId }
      : undefined,
  });
};

const notifyStudentOnSwapEvent = async ({ studentObjectId, requestId, type, title, message }) => {
  const recipient = await resolveStudentRecipient({ studentObjectId, requiredStudentType: "NORMAL" });
  if (!recipient) return null;
  return createNotification({
    recipient,
    type,
    title,
    message,
    channels: ["IN_APP"],
    relatedEntity: requestId ? { entityType: "WholeScheduleSwapRequest", entityId: requestId } : undefined,
  });
};

/**
 * Requirement 117: Advising student receives notification when advising schedule is ready for review.
 */
const notifyStudentOnAdvisingReview = async ({
  studentUserId,
  studentObjectId,
  studentId,
  termSeason,
  scheduleId,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "ADVISING",
  });
  if (!recipient) return null;

  return createNotification({
    recipient,
    type: "ADVISING_SCHEDULE_REVIEW",
    title: "Advising Schedule Ready for Review",
    message: `Your advising schedule draft for ${termSeason || "the upcoming semester"} has been reviewed and is ready for your review.`,
    channels: ["IN_APP"],
    relatedEntity: scheduleId
      ? { entityType: "Schedule", entityId: scheduleId }
      : undefined,
  });
};

/**
 * Requirement 117: Advising student receives notification on slot-change decision.
 */
const notifyStudentOnSlotChangeDecision = async ({
  studentUserId,
  studentObjectId,
  studentId,
  requestId,
  courseCode,
  status,
  responseNote,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "ADVISING",
  });
  if (!recipient) return null;

  const isApproved = status === "APPROVED";
  const noteStr = responseNote ? ` Note: ${responseNote}` : "";
  return createNotification({
    recipient,
    type: isApproved ? "SLOT_CHANGE_APPROVED" : "SLOT_CHANGE_REJECTED",
    title: isApproved ? "Slot-Change Request Approved" : "Slot-Change Request Rejected",
    message: `Your slot-change request for ${courseCode || "your course"} has been ${status.toLowerCase()}.${noteStr}`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "SlotChangeRequest", entityId: requestId }
      : undefined,
  });
};

/**
 * Requirement 117: Student receives notification on schedule processing.
 */
const notifyStudentOnScheduleProcessed = async ({
  studentUserId,
  studentObjectId,
  studentId,
  scheduleId,
  termSeason,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
  });
  if (!recipient) return null;

  return createNotification({
    recipient,
    type: "SCHEDULE_PROCESSED",
    title: "Schedule Processed",
    message: `Your schedule for ${termSeason || "the upcoming semester"} has been finalized and processed.`,
    channels: ["IN_APP"],
    relatedEntity: scheduleId
      ? { entityType: "Schedule", entityId: scheduleId }
      : undefined,
  });
};

/**
 * Requirement 117: Student receives notification on schedule reopening.
 */
const notifyStudentOnScheduleReopened = async ({
  studentUserId,
  studentObjectId,
  studentId,
  scheduleId,
  reason,
  termSeason,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
  });
  if (!recipient) return null;

  const reasonStr = reason ? ` Reason: ${reason}` : "";
  return createNotification({
    recipient,
    type: "SCHEDULE_REOPENED",
    title: "Schedule Reopened",
    message: `Your processed schedule for ${termSeason || "the upcoming semester"} has been reopened.${reasonStr}`,
    channels: ["IN_APP"],
    relatedEntity: scheduleId
      ? { entityType: "Schedule", entityId: scheduleId }
      : undefined,
  });
};

/**
 * Requirement 117: Advising student receives notification on extra-hours decision.
 */
const notifyStudentOnExtraHoursDecision = async ({
  studentUserId,
  studentObjectId,
  studentId,
  requestId,
  status,
  requestedHours,
  decisionNote,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "ADVISING",
  });
  if (!recipient) return null;

  const isApproved = status === "APPROVED";
  const hoursStr = requestedHours ? ` for ${requestedHours} credit hour(s)` : "";
  const noteStr = decisionNote ? ` Note: ${decisionNote}` : "";
  return createNotification({
    recipient,
    type: isApproved ? "EXTRA_HOURS_APPROVED" : "EXTRA_HOURS_REJECTED",
    title: isApproved ? "Extra-Hours Request Approved" : "Extra-Hours Request Rejected",
    message: `Your extra-hours request${hoursStr} has been ${status.toLowerCase()}.${noteStr}`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "ExtraHoursRequest", entityId: requestId }
      : undefined,
  });
};

/**
 * Requirement 117: Student receives notification on payment.
 */
const notifyStudentOnPayment = async ({
  studentUserId,
  studentObjectId,
  studentId,
  amount,
  transactionReference,
  recordId,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
  });
  if (!recipient) return null;

  const refStr = transactionReference ? ` (Ref: ${transactionReference})` : "";
  return createNotification({
    recipient,
    type: "PAYMENT_RECORDED",
    title: "Payment Recorded",
    message: `A payment of ${amount} EGP has been recorded to your student account${refStr}.`,
    channels: ["IN_APP"],
    relatedEntity: recordId
      ? { entityType: "FinancialRecord", entityId: recordId }
      : undefined,
  });
};

/**
 * Requirement 117: Advising student receives notification on deferred charge.
 */
const notifyStudentOnDeferredCharge = async ({
  studentUserId,
  studentObjectId,
  studentId,
  amount,
  deferredChargeReference,
  recordId,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "ADVISING",
  });
  if (!recipient) return null;

  const refStr = deferredChargeReference ? ` (Ref: ${deferredChargeReference})` : "";
  return createNotification({
    recipient,
    type: "DEFERRED_CHARGE_RECORDED",
    title: "Deferred Charge Recorded",
    message: deferredChargeReference
      ? `A deferred charge of EGP ${amount} has been added to your next installment${refStr}.`
      : `A deferred charge of EGP ${amount} was recorded and will be added to your next installment when it is created.`,
    channels: ["IN_APP"],
    relatedEntity: recordId
      ? { entityType: "FinancialRecord", entityId: recordId }
      : undefined,
  });
};

/**
 * Requirement 117: Student receives notification on refund.
 */
const notifyStudentOnRefund = async ({
  studentUserId,
  studentObjectId,
  studentId,
  amount,
  recordId,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
  });
  if (!recipient) return null;

  return createNotification({
    recipient,
    type: "REFUND_RECORDED",
    title: "Refund Processed",
    message: `A refund of ${amount} EGP has been credited to your account.`,
    channels: ["IN_APP"],
    relatedEntity: recordId
      ? { entityType: "FinancialRecord", entityId: recordId }
      : undefined,
  });
};

/**
 * Requirement 117: Student receives notification on graduation plan decision.
 */
const notifyStudentOnGraduationPlanDecision = async ({
  studentUserId,
  studentObjectId,
  studentId,
  planId,
  status,
  responseNote,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
  });
  if (!recipient) return null;

  const isAccepted = status === "ACCEPTED";
  const noteStr = responseNote ? ` Note: ${responseNote}` : "";
  return createNotification({
    recipient,
    type: isAccepted ? "GRADUATION_PLAN_ACCEPTED" : "GRADUATION_PLAN_REJECTED",
    title: isAccepted ? "Graduation Plan Accepted" : "Graduation Plan Rejected",
    message: `Your graduation plan has been ${status.toLowerCase()}.${noteStr}`,
    channels: ["IN_APP"],
    relatedEntity: planId
      ? { entityType: "GraduationPlan", entityId: planId }
      : undefined,
  });
};

/**
 * Requirement 117: Advising student receives notification on exit-exam decision.
 */
const notifyStudentOnExitExamDecision = async ({
  studentUserId,
  studentObjectId,
  studentId,
  requestId,
  courseCode,
  status,
  responseNote,
}) => {
  const recipient = await resolveStudentRecipient({
    studentUserId,
    studentObjectId,
    studentId,
    requiredStudentType: "ADVISING",
  });
  if (!recipient) return null;

  const isApproved = status === "APPROVED";
  const courseStr = courseCode ? ` for ${courseCode}` : "";
  const noteStr = responseNote ? ` Note: ${responseNote}` : "";
  return createNotification({
    recipient,
    type: isApproved ? "EXIT_EXAM_APPROVED" : "EXIT_EXAM_REJECTED",
    title: isApproved ? "Exit-Exam Request Approved" : "Exit-Exam Request Rejected",
    message: `Your exit-exam request${courseStr} has been ${status.toLowerCase()}.${noteStr}`,
    channels: ["IN_APP"],
    relatedEntity: requestId
      ? { entityType: "ExitExamRequest", entityId: requestId }
      : undefined,
  });
};

const formatSlotRange = (firstSlot, lastSlot) =>
  Number(firstSlot) === Number(lastSlot) ? `slot ${firstSlot}` : `slots ${firstSlot}–${lastSlot}`;

const notifyStaffOnRoomReservationSubmitted = async ({
  actorUserId,
  reservationId,
  roomCode,
  date,
  firstSlot,
  lastSlot,
  requesterName,
}) => {
  try {
    const staff = await User.find({
      role: { $in: ["COORDINATOR", "ADMINISTRATOR"] },
      accountStatus: "ACTIVE",
    })
      .select("_id")
      .lean();
    const requesterLabel = requesterName || "A user";
    return notifyAffectedUsers({
      actorUserId,
      recipientUserIds: staff.map((user) => user._id),
      type: "ROOM_RESERVATION_SUBMITTED",
      title: "Room Reservation Request Submitted",
      message: `${requesterLabel} requested room ${roomCode} on ${date} (${formatSlotRange(firstSlot, lastSlot)}).`,
      relatedEntity: reservationId ? { entityType: "RoomReservation", entityId: reservationId } : undefined,
    });
  } catch (error) {
    console.error("Failed to notify staff of room reservation request:", error);
    return [];
  }
};

const notifyUserOnRoomReservationDecision = async ({
  actorUserId,
  recipientUserId,
  reservationId,
  roomCode,
  date,
  firstSlot,
  lastSlot,
  status,
  decisionNote,
}) => {
  try {
    const isApproved = status === "APPROVED";
    const noteStr = decisionNote ? ` Note: ${decisionNote}` : "";
    return notifyAffectedUsers({
      actorUserId,
      recipientUserIds: [recipientUserId],
      type: isApproved ? "ROOM_RESERVATION_APPROVED" : "ROOM_RESERVATION_REJECTED",
      title: isApproved ? "Room Reservation Approved" : "Room Reservation Rejected",
      message: `Your room reservation request for ${roomCode} on ${date} (${formatSlotRange(firstSlot, lastSlot)}) was ${status.toLowerCase()}.${noteStr}`,
      relatedEntity: reservationId ? { entityType: "RoomReservation", entityId: reservationId } : undefined,
    });
  } catch (error) {
    console.error("Failed to notify requester of room reservation decision:", error);
    return [];
  }
};

const notifyOnRoomReservationCancelled = async ({
  actorUserId,
  requesterUserId,
  cancelledByStaff,
  reservationId,
  roomCode,
  date,
  firstSlot,
  lastSlot,
  reason,
  requesterName,
}) => {
  try {
    const reasonStr = reason ? ` Reason: ${reason}` : "";
    if (cancelledByStaff) {
      return notifyAffectedUsers({
        actorUserId,
        recipientUserIds: [requesterUserId],
        type: "ROOM_RESERVATION_CANCELLED",
        title: "Room Reservation Cancelled",
        message: `Your approved reservation for ${roomCode} on ${date} (${formatSlotRange(firstSlot, lastSlot)}) was cancelled by staff.${reasonStr}`,
        relatedEntity: reservationId ? { entityType: "RoomReservation", entityId: reservationId } : undefined,
      });
    }
    const staff = await User.find({
      role: { $in: ["COORDINATOR", "ADMINISTRATOR"] },
      accountStatus: "ACTIVE",
    })
      .select("_id")
      .lean();
    const requesterLabel = requesterName || "A user";
    return notifyAffectedUsers({
      actorUserId,
      recipientUserIds: staff.map((user) => user._id),
      type: "ROOM_RESERVATION_CANCELLED",
      title: "Approved Room Reservation Cancelled",
      message: `${requesterLabel} cancelled their approved reservation for ${roomCode} on ${date} (${formatSlotRange(firstSlot, lastSlot)}).${reasonStr}`,
      relatedEntity: reservationId ? { entityType: "RoomReservation", entityId: reservationId } : undefined,
    });
  } catch (error) {
    console.error("Failed to notify on room reservation cancellation:", error);
    return [];
  }
};

module.exports = {
  getMyNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  createNotification,
  notifyAffectedUsers,
  notifyRequestAdvisor,
  notifyAssignedAdvisorOnScheduleChange,
  resolveStudentRecipient,
  notifyAdvisorOnStudentAssignment,
  notifyAdvisorOnSlotChangeSubmission,
  notifyAdvisorOnSlotChangeWithdrawal,
  notifyCoordinatorsOnActionRequired,
  notifyCoordinatorsOnGraduationPlanSubmission,
  notifyCoordinatorsOnExitExamRequest,
  notifyCoordinatorsOnMandatoryCourseRemoval,
  notifyCoordinatorsOnExtraHoursRequest,
  notifyCoordinatorsOnFinancialReversal,
  notifyStudentOnOpenSwap,
  notifyStudentOnCompletedSwap,
  notifyStudentOnSwapEvent,
  notifyStudentOnAdvisingReview,
  notifyStudentOnSlotChangeDecision,
  notifyStudentOnScheduleProcessed,
  notifyStudentOnScheduleReopened,
  notifyStudentOnExtraHoursDecision,
  notifyStudentOnPayment,
  notifyStudentOnDeferredCharge,
  notifyStudentOnRefund,
  notifyStudentOnGraduationPlanDecision,
  notifyStudentOnExitExamDecision,
  notifyStaffOnRoomReservationSubmitted,
  notifyUserOnRoomReservationDecision,
  notifyOnRoomReservationCancelled,
};
