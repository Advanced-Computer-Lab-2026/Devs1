const mongoose = require("mongoose");
const { changedDeadlines, notifyTermDeadlineChange, syncSwapRequestDeadlineStatuses } = require("./swapDeadlineService");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const Schedule = require("../models/Schedule");
const AcademicRecord = require("../models/AcademicRecord");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const { notifyAffectedUsers } = require("./notificationService");

const createAcademicTerm = async (termData) => {
  const existingTerm = await AcademicTerm.findOne({
    academicYear: termData.academicYear,
    season: termData.season,
  });

  if (existingTerm) {
    const error = new Error(`Academic term ${termData.season} ${termData.academicYear} already exists.`);
    error.statusCode = 409;
    throw error;
  }

  const term = new AcademicTerm(termData);
  await term.save();
  return term;
};

const getAllAcademicTerms = async () => {
  return await AcademicTerm.find().sort({ termStartDate: -1 });
};

const getAcademicTermById = async (termId, session = null) => {
  const query = AcademicTerm.findById(termId);
  const term = await (session ? query.session(session) : query);
  if (!term) {
    const error = new Error("Academic term not found.");
    error.statusCode = 404;
    throw error;
  }
  return term;
};

const getCurrentActiveAcademicTerm = async (referenceDate = new Date(), session = null) => {
  // Requirement 80: readiness resolves the current term in its transaction;
  // existing readers continue using the same date-based selection without a session.
  const read = (query) => session ? query.session(session) : query;
  // First attempt: currently active by term start and end date
  let activeTerm = await read(AcademicTerm.findOne({
    termStartDate: { $lte: referenceDate },
    termEndDate: { $gte: referenceDate },
  }));

  // Second attempt: if no term currently in session, pick the nearest upcoming term
  if (!activeTerm) {
    activeTerm = await read(AcademicTerm.findOne({
      termStartDate: { $gte: referenceDate },
    }).sort({ termStartDate: 1 }));
  }

  // Fallback: most recent term
  if (!activeTerm) {
    activeTerm = await read(AcademicTerm.findOne().sort({ termEndDate: -1 }));
  }

  return activeTerm;
};

const updateAcademicTerm = async (termId, updateData) => {
  const current = await AcademicTerm.findById(termId);
  if (!current) {
    const error = new Error("Academic term not found.");
    error.statusCode = 404;
    throw error;
  }

  const merged = { ...current.toObject(), ...updateData };
  if (updateData.academicYear || updateData.season) {
    const existing = await AcademicTerm.findOne({
      _id: { $ne: termId },
      academicYear: merged.academicYear,
      season: merged.season,
    });
    if (existing) {
      const error = new Error(
        `Another academic term for ${merged.season} ${merged.academicYear} already exists.`
      );
      error.statusCode = 409;
      throw error;
    }
  }

  if (updateData.season && updateData.season !== current.season) {
    const linkedOfferings = await CourseOffering.find({ academicTerm: termId })
      .select("course").populate("course", "code offeringSeasons").lean();
    const incompatible = linkedOfferings.find(({ course }) =>
      !course || (course.offeringSeasons?.length && !course.offeringSeasons.includes(updateData.season)));
    if (incompatible) {
      const error = new Error(incompatible.course
        ? `${incompatible.course.code} has an offering in this term but is not offered in ${updateData.season}. Update the course's offered seasons or remove the offering before changing the term season.`
        : "An offering in this term references a missing course. Resolve it before changing the term season.");
      error.statusCode = 409;
      throw error;
    }
  }

  const deadlineChanges = changedDeadlines(current, updateData);
  const teachingDatesChanged = [
    current.teachingStartDate ? new Date(current.teachingStartDate).getTime() : null,
    current.teachingEndDate ? new Date(current.teachingEndDate).getTime() : null,
  ];
  Object.assign(current, updateData);
  const teachingDatesUpdated = teachingDatesChanged[0] !== (current.teachingStartDate ? new Date(current.teachingStartDate).getTime() : null) ||
    teachingDatesChanged[1] !== (current.teachingEndDate ? new Date(current.teachingEndDate).getTime() : null);
  const changed = current.isModified();
  if (deadlineChanges.length) {
    // The term change and its persistent student notices commit together.
    await mongoose.connection.transaction(async session => {
      await current.save({ session });
      await notifyTermDeadlineChange(current, deadlineChanges, session);
    });
    try { await syncSwapRequestDeadlineStatuses(current); }
    catch (error) { console.error("Swap deadline reconciliation will be retried by the background job:", error.message); }
  } else {
    await current.save();
  }
  if (changed) try {
    const [scheduled, recorded] = await Promise.all([
      Schedule.find({ academicTerm: termId }).distinct("student"),
      AcademicRecord.find({ academicTerm: termId }).distinct("student"),
    ]);
    const studentIds = [...new Set([...scheduled, ...recorded].map(String))];
    if (studentIds.length) {
      const [students, assignments] = await Promise.all([
        Student.find({ _id: { $in: studentIds } }).select("user studentType").lean(),
        AdvisorAssignment.find({ student: { $in: studentIds }, status: "ACTIVE" }).select("advisor").lean(),
      ]);
      const advisors = assignments.length ? await Advisor.find({ _id: { $in: assignments.map((item) => item.advisor) } }).select("user").lean() : [];
      await notifyAffectedUsers({ recipientUserIds: [...students.filter(student => !deadlineChanges.length || student.studentType !== "NORMAL").map((student) => student.user), ...advisors.map((advisor) => advisor.user)],
        type: "LINKED_ACADEMIC_TERM_UPDATED", title: "Academic term updated",
        message: `Dates or details for ${current.season} ${current.academicYear} were updated.`,
        relatedEntity: { entityType: "AcademicTerm", entityId: current._id } });
    }
  } catch (error) { console.error("Failed to announce linked term update:", error); }
  if (teachingDatesUpdated) {
    const processedStudentIds = await Schedule.find({ academicTerm: termId, status: "PROCESSED" }).distinct("student");
    if (processedStudentIds.length) {
      await require("./calendarService").autoSyncStudentsSchedules(processedStudentIds.map((id) => ({ studentId: id })));
    }
  }
  return current;
};

const deleteAcademicTerm = async (termId) => {
  const [offeringCount, templateCount, scheduleCount, recordCount] = await Promise.all([
    CourseOffering.countDocuments({ academicTerm: termId }),
    StandardScheduleTemplate.countDocuments({ academicTerm: termId }),
    Schedule.countDocuments({ academicTerm: termId }),
    AcademicRecord.countDocuments({ academicTerm: termId }),
  ]);
  const references = offeringCount + templateCount + scheduleCount + recordCount;
  if (references > 0) {
    const error = new Error(
      `Cannot delete this academic term because it is referenced by ${references} offering, schedule, template or academic record document(s).`
    );
    error.statusCode = 409;
    throw error;
  }

  const deleted = await AcademicTerm.findByIdAndDelete(termId);
  if (!deleted) {
    const error = new Error("Academic term not found.");
    error.statusCode = 404;
    throw error;
  }
  return deleted;
};

module.exports = {
  createAcademicTerm,
  getAllAcademicTerms,
  getAcademicTermById,
  getCurrentActiveAcademicTerm,
  updateAcademicTerm,
  deleteAcademicTerm,
};
