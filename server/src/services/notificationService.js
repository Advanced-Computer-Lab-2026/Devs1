const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Student = require("../models/Student");
const Course = require("../models/Course");
const User = require("../models/User");

const getMyNotifications = async (userId) => {
  return Notification.find({
    recipient: userId,
    channels: "IN_APP",
  }).sort({ createdAt: -1 });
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

  return notification;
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

module.exports = {
  getMyNotifications,
  markNotificationAsRead,
  createNotification,
  notifyAdvisorOnStudentAssignment,
  notifyAdvisorOnSlotChangeSubmission,
  notifyAdvisorOnSlotChangeWithdrawal,
  notifyCoordinatorsOnActionRequired,
  notifyCoordinatorsOnGraduationPlanSubmission,
  notifyCoordinatorsOnExitExamRequest,
  notifyCoordinatorsOnMandatoryCourseRemoval,
  notifyCoordinatorsOnExtraHoursRequest,
  notifyCoordinatorsOnFinancialReversal,
};
