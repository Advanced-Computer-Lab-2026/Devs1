const User = require("../models/User");
const ExitExamRequest = require("../models/ExitExamRequest");
const GraduationPlan = require("../models/GraduationPlan");
const { getAcademicHistory } = require("./academicHistoryService");
const { notifyStudentOnExitExamDecision, notifyAffectedUsers } = require("./notificationService");

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const decideCoordinatorExitExamRequest = async (viewer, requestId, decision) => {
  if (viewer?.role !== "COORDINATOR" || !OBJECT_ID_PATTERN.test(requestId || "")) {
    throw httpError(403, "Only Coordinators can decide exit-exam requests.");
  }
  const status = decision?.status;
  const responseNote = typeof decision?.responseNote === "string" ? decision.responseNote.trim() : "";
  if (!["APPROVED", "REJECTED"].includes(status) || !responseNote || responseNote.length > 2000) {
    throw httpError(400, "An approval or rejection and a response note of 1 to 2000 characters are required.");
  }

  const coordinator = await User.findById(viewer.id).select("role accountStatus").lean();
  if (!coordinator || coordinator.role !== "COORDINATOR" || coordinator.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Coordinator account is required.");
  }
  const request = await ExitExamRequest.findOne({ _id: requestId, status: "PENDING" })
    .populate({ path: "student", select: "studentId studentType enrollmentStatus user major", populate: { path: "user", select: "role accountStatus fullName" } })
    .populate({ path: "advisor", select: "user", populate: { path: "user", select: "role fullName" } })
    .populate("failedCourse", "code name majors")
    .lean();
  if (!request) {
    const exists = await ExitExamRequest.exists({ _id: requestId });
    if (!exists) throw httpError(404, "Exit-exam request not found.");
    throw httpError(409, "This exit-exam request has already been decided. Reload the graduation plan.");
  }
  const { student, advisor, failedCourse } = request;
  if (!student || student.studentType !== "ADVISING" || student.enrollmentStatus !== "ACTIVE" ||
      student.user?.role !== "STUDENT" || student.user.accountStatus !== "ACTIVE" ||
      !advisor?.user || advisor.user.role !== "ADVISOR" || !failedCourse ||
      !failedCourse.majors?.includes(student.major)) {
    throw httpError(409, "The request has an invalid or inactive student, Advisor or course reference.");
  }
  const submittedPlan = await GraduationPlan.findOne({
    status: "SUBMITTED",
    student: student._id,
    createdByAdvisor: advisor._id,
    "terms.courses.exitExamRequest": requestId,
  }).select("_id terms").lean();
  if (!submittedPlan) {
    throw httpError(409, "Exit-exam decisions are made from this student's submitted graduation plan that includes the request.");
  }

  if (status === "APPROVED") {
    const history = await getAcademicHistory({ id: String(coordinator._id), role: "COORDINATOR" }, student.studentId);
    const failedCourses = history.remainingCourses.filter((course) => course.status === "FAILED");
    if (failedCourses.length !== 1 || failedCourses[0].courseId !== String(failedCourse._id)) {
      throw httpError(409, "Approval requires this to be the student's only remaining failed course. Refresh the academic history before deciding.");
    }
  } else {
    const returnedPlan = await GraduationPlan.updateOne(
      { _id: submittedPlan._id, status: "SUBMITTED", "terms.courses.exitExamRequest": requestId },
      { $set: { status: "DRAFT", responseNote }, $unset: { submittedAt: 1, decidedAt: 1, decidedBy: 1 } },
      { runValidators: true }
    );
    if (returnedPlan.modifiedCount !== 1) {
      throw httpError(409, "The graduation plan changed before the exit-exam rejection could be saved. Reload the plan and try again.");
    }
  }

  const decidedAt = new Date();
  const updated = await ExitExamRequest.findOneAndUpdate(
    { _id: requestId, status: "PENDING" },
    { $set: { status, responseNote, decidedAt, decidedBy: coordinator._id } },
    { new: true, runValidators: true }
  ).select("_id status responseNote decidedAt").lean();
  if (!updated) throw httpError(409, "This exit-exam request was decided by another Coordinator. Reload the graduation plan.");

  if (status === "APPROVED") {
    const hasOtherCourses = (submittedPlan.terms || []).some((term) =>
      (term.courses || []).some((course) => !course.viaExitExam)
    );
    if (!hasOtherCourses) {
      await GraduationPlan.updateOne(
        { _id: submittedPlan._id, status: "SUBMITTED", "terms.courses.exitExamRequest": requestId },
        { $set: { status: "EXIT_EXAM_APPROVED" } },
        { runValidators: true }
      );
    }
  }

  try {
    await notifyStudentOnExitExamDecision({
      studentUserId: student.user._id,
      studentObjectId: student._id,
      requestId: updated._id,
      courseCode: failedCourse.code,
      status: updated.status,
      responseNote: updated.responseNote,
    });
  } catch (error) { console.error("Failed to notify advising student of exit-exam decision:", error); }
  try {
    await notifyAffectedUsers({ actorUserId: coordinator._id, recipientUserIds: [advisor.user._id],
      type: "EXIT_EXAM_DECIDED_ADVISOR", title: "Exit-exam request decision",
      message: `The exit-exam request for ${failedCourse.code} was ${updated.status.toLowerCase()}. ${responseNote}`,
      relatedEntity: { entityType: "ExitExamRequest", entityId: updated._id } });
  } catch (error) { console.error("Failed to notify Advisor of exit-exam decision:", error); }

  return {
    id: String(updated._id),
    status: updated.status,
    responseNote: updated.responseNote,
    decidedAt: updated.decidedAt,
  };
};

module.exports = { decideCoordinatorExitExamRequest };
