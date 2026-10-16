const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const Course = require("../models/Course");
const Schedule = require("../models/Schedule");
const MandatoryCourseRemovalRequest = require("../models/MandatoryCourseRemovalRequest");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Requirement 69: decide a pending removal and update its unprocessed drafts
// atomically. A transaction retry rechecks the request's status, so a second
// decision cannot overwrite the first or partially remove the course.
const decideMandatoryCourseRemoval = async (viewer, requestId, decision) => {
  if (viewer?.role !== "COORDINATOR") {
    throw httpError(403, "Only Coordinators can decide mandatory-course removal requests.");
  }
  if (typeof requestId !== "string" || !/^[0-9a-fA-F]{24}$/.test(requestId)) {
    throw httpError(400, "A valid removal request identifier is required.");
  }
  const { status, responseNote } = decision || {};
  if (!["APPROVED", "REJECTED"].includes(status) || typeof responseNote !== "string" ||
      !responseNote.trim() || responseNote.trim().length > 2000) {
    throw httpError(400, "An approval or rejection and a response note of 1 to 2000 characters are required.");
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const coordinator = await User.findById(viewer.id)
        .select("role accountStatus").session(session).lean();
      if (!coordinator || coordinator.role !== "COORDINATOR" || coordinator.accountStatus !== "ACTIVE") {
        throw httpError(403, "An active Coordinator account is required.");
      }

      const request = await MandatoryCourseRemovalRequest.findById(requestId).session(session);
      if (!request) throw httpError(404, "Mandatory-course removal request not found.");
      if (request.status !== "PENDING") {
        throw httpError(409, "This request has already been decided. Reload the student's details.");
      }

      const student = await Student.findById(request.student)
        .populate("user", "role").session(session).lean();
      const course = await Course.findById(request.course).select("code name").session(session).lean();
      const advisor = await Advisor.findById(request.advisor)
        .populate("user", "role").session(session).lean();
      if (!student || student.studentType !== "ADVISING" || student.user?.role !== "STUDENT" ||
          !course || !advisor || advisor.user?.role !== "ADVISOR") {
        throw httpError(409, "The request has an invalid student, course or Advisor reference and must be corrected before a decision.");
      }

      let updatedSchedules = 0;
      if (status === "APPROVED") {
        // Removal requests currently apply to the student/course rather than a
        // term. Preserve that existing scope and leave processed/standard
        // schedules, academic records, approvals and payments untouched.
        const schedules = await Schedule.find({
          student: student._id,
          scheduleType: "ADVISING",
          status: { $ne: "PROCESSED" },
          "entries.course": request.course,
        }).session(session);

        for (const schedule of schedules) {
          schedule.entries = schedule.entries.filter((entry) => String(entry.course) !== String(request.course));
          schedule.registeredCreditHours = schedule.entries.reduce((total, entry) => total + entry.creditHours, 0);
          schedule.status = "DRAFT";
          schedule.readyForStudentReviewAt = undefined;
          schedule.version = (schedule.version || 1) + 1;
          schedule.lastUpdatedBy = coordinator._id;
          await schedule.save({ session });
          updatedSchedules += 1;
        }
      }

      request.status = status;
      request.responseNote = responseNote.trim();
      request.decidedAt = new Date();
      request.decidedBy = coordinator._id;
      await request.save({ session });
      result = {
        requestId: String(request._id),
        studentId: student.studentId,
        course: { code: course.code, name: course.name },
        status: request.status,
        responseNote: request.responseNote,
        decidedAt: request.decidedAt,
        updatedSchedules,
      };
    });
  } finally {
    await session.endSession();
  }
  return result;
};

module.exports = { decideMandatoryCourseRemoval };
