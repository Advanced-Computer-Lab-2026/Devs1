const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const BachelorOffering = require("../models/BachelorOffering");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const WholeScheduleSwapRequest = require("../models/WholeScheduleSwapRequest");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { loadBachelorEligibility, BACHELOR_SEASONS } = require("./bachelorProjectService");
const { notifyAffectedUsers } = require("./notificationService");
const { recordScheduleActivity } = require("./scheduleActivityService");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const read = (query, session) => session ? query.session(session) : query;

const loadStudentContext = async (studentId, session = null) => {
  const student = await read(Student.findOne({ studentId, studentType: "NORMAL" })
    .populate("user", "role accountStatus"), session).lean();
  if (!student || student.user?.role !== "STUDENT") throw httpError(404, "Normal student not found.");
  const records = await read(AcademicRecord.find({ student: student._id }).populate("course", "code")
    .populate("academicTerm", "season"), session).lean();
  const eligibility = await loadBachelorEligibility({ student, records, session });
  return { student, eligibility };
};

// Match the advising choice: this term's season, or the next configured term
// of the other season. A specific project requires an actual target term.
const loadSeasonTerms = async (session = null) => {
  const currentTerm = await getCurrentActiveAcademicTerm(new Date(), session);
  const options = await Promise.all(BACHELOR_SEASONS.map(async (season) => ({
    season,
    term: !currentTerm ? null : currentTerm.season === season ? currentTerm :
      await read(AcademicTerm.findOne({ season, termStartDate: { $gt: currentTerm.termStartDate } })
        .sort({ termStartDate: 1 }), session),
  })));
  return { currentTerm, options };
};

const loadTermContext = async (studentContext, term, session = null) => {
  const { student } = studentContext;
  const [schedule, swap] = await Promise.all([
    term ? read(Schedule.findOne({ student: student._id, academicTerm: term._id }), session) : null,
    term ? read(WholeScheduleSwapRequest.exists({ requester: student._id, academicTerm: term._id, status: "OPEN" }), session) : null,
  ]);
  const template = schedule?.standardScheduleTemplate
    ? await read(StandardScheduleTemplate.findById(schedule.standardScheduleTemplate), session).lean() : null;
  return { ...studentContext, term, schedule, swap, template };
};

const blocker = ({ student, term, schedule, swap, template, eligibility }) => {
  if (eligibility?.status === "DONE") {
    return "The bachelor project is already completed in semester 8.";
  }
  if (student.enrollmentStatus !== "ACTIVE" || student.user.accountStatus !== "ACTIVE") {
    return "A bachelor project cannot be assigned to an inactive student.";
  }
  if (!term) return "An academic term is required before assigning a bachelor project.";
  if (!BACHELOR_SEASONS.includes(term.season)) return "Bachelor projects can only be taken in Winter or Spring.";
  if (schedule && (schedule.scheduleType !== "STANDARD" || schedule.status !== "PROCESSED")) {
    return "The student needs an empty, processed standard schedule before a project can be assigned.";
  }
  if (schedule && (!Array.isArray(schedule.entries) || schedule.entries.length || schedule.registeredCreditHours !== 0)) {
    return "The student's assigned course schedule must be empty before a bachelor project can be assigned.";
  }
  if (schedule?.standardScheduleTemplate && (!template || String(template.academicTerm) !== String(term._id) ||
      template.major !== student.major || template.semester !== student.currentSemester)) {
    return "The assigned schedule template no longer matches this student and term. Reassign the schedule first.";
  }
  if (swap) return "Withdraw the student's open schedule-swap request before assigning a bachelor project.";
  return "";
};

const toOffering = (offering) => ({
  id: String(offering._id),
  code: offering.bachelorProject.code,
  title: offering.bachelorProject.title,
  supervisor: offering.bachelorProject.supervisor,
  meetings: offering.meetings,
});

const getTermSummary = async (context) => {
  const { student, term, schedule, eligibility } = context;
  const selectedId = schedule?.bachelorProject?.offering;
  const offerings = term ? await BachelorOffering.find({
    academicTerm: term._id, publicationStatus: "PUBLISHED",
    $or: [{ assignedStudent: null }, { assignedStudent: student._id }],
  }).populate("bachelorProject").lean() : [];
  const available = offerings.filter((offering) => offering.bachelorProject?.majors.includes(student.major));
  const selected = available.find((offering) => String(offering._id) === String(selectedId));
  const message = blocker(context) || (!eligibility.eligible ? "The student is not eligible for the bachelor project." : "");
  return {
    ...eligibility,
    academicTerm: term ? { id: String(term._id), season: term.season, academicYear: term.academicYear } : null,
    version: schedule?.version || 0,
    selected: selected ? toOffering(selected) : null,
    assigned: Boolean(selectedId),
    offerings: available.filter((offering) => !offering.assignedStudent).map(toOffering)
      .sort((a, b) => a.code.localeCompare(b.code)),
    canAdd: !selectedId && !message,
    canRemove: Boolean(selectedId) && !blocker(context),
    message: selectedId && !selected ? "The assigned project is unavailable. Contact administration to repair its references." : message,
  };
};

const getNormalBachelorProject = async (studentId) => {
  const studentContext = await loadStudentContext(studentId);
  const { currentTerm, options } = await loadSeasonTerms();
  const seasonOptions = await Promise.all(options.map(async ({ season, term }) => ({
    ...(await getTermSummary(await loadTermContext(studentContext, term))),
    season,
    isCurrentTerm: Boolean(term && String(term._id) === String(currentTerm?._id)),
    ...(!term ? { message: currentTerm
      ? `The next ${season === "WINTER" ? "Winter" : "Spring"} academic term has not been configured yet.`
      : "An academic term is required before assigning a bachelor project." } : {}),
  })));
  for (const option of seasonOptions) {
    const other = seasonOptions.find((candidate) => candidate.assigned && candidate.season !== option.season);
    if (other) {
      option.canAdd = false;
      option.message = `A bachelor project is already assigned for ${other.academicTerm.season === "WINTER" ? "Winter" : "Spring"} ${other.academicTerm.academicYear}. Remove it before assigning another term.`;
    }
  }
  return { ...(seasonOptions.find((option) => option.isCurrentTerm) || seasonOptions[0]), seasonOptions };
};

const changeNormalBachelorProject = async (viewer, studentId, input, { removing = false } = {}) => {
  if (viewer?.role !== "COORDINATOR") throw httpError(403, "Only coordinators can assign normal-student bachelor projects.");
  const staff = await User.findOne({ _id: viewer.id, role: "COORDINATOR", accountStatus: "ACTIVE" }).lean();
  if (!staff) throw httpError(403, "An active Coordinator account is required.");
  const { academicTerm, bachelorOffering, version } = input;
  const session = await mongoose.startSession();
  let recipient;
  let processed;
  let selectedTermLabel;
  try {
    await session.withTransaction(async () => {
      // Both season choices share this student lock. Concurrent requests for
      // different terms must not reserve two projects for the same student.
      const locked = await Student.updateOne({ studentId, studentType: "NORMAL" },
        { $inc: { __v: 1 } }, { runValidators: true, session });
      if (!locked.matchedCount) throw httpError(404, "Normal student not found.");
      const studentContext = await loadStudentContext(studentId, session);
      const { options } = await loadSeasonTerms(session);
      const selectedTerm = options.find((option) => String(option.term?._id) === academicTerm.toLowerCase())?.term;
      if (!selectedTerm) throw httpError(409, "The selected Winter or Spring term changed or is unavailable. Reload the student's details.");
      const context = await loadTermContext(studentContext, selectedTerm, session);
      const { student, term, schedule, eligibility } = context;
      const message = blocker(context);
      if (message) throw httpError(409, message);
      if ((schedule?.version || 0) !== version) throw httpError(409, "The schedule changed. Reload the student's details.");
      const assignedId = schedule?.bachelorProject?.offering;
      if (removing) {
        if (!assignedId) throw httpError(409, "This student has no assigned bachelor project.");
        const released = await BachelorOffering.updateOne({ _id: assignedId, assignedStudent: student._id },
          { $set: { assignedStudent: null }, $unset: { assignedAt: 1 } }, { runValidators: true, session });
        if (released.modifiedCount !== 1) throw httpError(409, "The project assignment changed. Reload the student's details.");
        if (schedule.standardScheduleTemplate) {
          schedule.bachelorProject = undefined;
          schedule.version += 1;
          schedule.lastUpdatedBy = staff._id;
          await schedule.save({ session });
        } else {
          await Schedule.deleteOne({ _id: schedule._id, version }, { session });
        }
      } else {
        if (!eligibility.eligible) throw httpError(409, `The student is not eligible for the bachelor project. ${eligibility.reasons.join(" ")}`);
        if (schedule?.bachelorProject) throw httpError(409, "This student already has a bachelor project.");
        if (await Schedule.exists({ student: student._id, academicTerm: {
          $in: options.filter((option) => option.term && String(option.term._id) !== String(term._id)).map((option) => option.term._id),
        }, bachelorProject: { $exists: true } }).session(session)) {
          throw httpError(409, "This student already has a bachelor project in the other season. Remove it before assigning another term.");
        }
        const offering = await BachelorOffering.findById(bachelorOffering).populate("bachelorProject").session(session);
        if (!offering?.bachelorProject) throw httpError(404, "Bachelor offering not found.");
        if (String(offering.academicTerm) !== String(term._id) || offering.publicationStatus !== "PUBLISHED") {
          throw httpError(409, "Choose a published bachelor project for the selected academic term.");
        }
        if (!offering.bachelorProject.majors.includes(student.major)) throw httpError(409, "This project is not offered to the student's major.");
        const now = new Date();
        const reserved = await BachelorOffering.findOneAndUpdate({ _id: offering._id, assignedStudent: null,
          academicTerm: term._id, publicationStatus: "PUBLISHED" },
        { $set: { assignedStudent: student._id, assignedAt: now } }, { returnDocument: "after", runValidators: true, session });
        if (!reserved) throw httpError(409, "This bachelor project is already assigned to another student.");
        const target = schedule || new Schedule({ student: student._id, academicTerm: term._id,
          scheduleType: "STANDARD", status: "PROCESSED", entries: [], registeredCreditHours: 0, version: 0 });
        target.bachelorProject = { season: term.season, addedBy: staff._id, addedAt: now,
          offering: offering._id, offeringAddedBy: staff._id, offeringAddedAt: now };
        target.version += 1;
        target.lastUpdatedBy = staff._id;
        target.processedAt = now;
        await target.save({ session });
        processed = { student: student._id, schedule: target._id, scheduleVersion: target.version };
      }
      recipient = student.user._id;
      selectedTermLabel = `${term.season === "WINTER" ? "Winter" : "Spring"} ${term.academicYear}`;
    });
  } catch (error) {
    if (error.code === 11000) throw httpError(409, "The schedule changed. Reload the student's details.");
    throw error;
  } finally {
    await session.endSession();
  }
  if (processed) {
    try {
      await recordScheduleActivity({ ...processed, action: "PROCESSED", staff });
    } catch (error) { console.error("Failed to record bachelor schedule activity:", error); }
  }
  try {
    await notifyAffectedUsers({ actorUserId: viewer.id, recipientUserIds: [recipient], type: "ASSIGNED_BACHELOR_UPDATED",
      title: removing ? "Bachelor project removed" : "Bachelor project assigned",
      message: `Your coordinator ${removing ? "removed" : "assigned"} your bachelor project for ${selectedTermLabel}.` });
  } catch (error) { console.error("Failed to announce normal bachelor assignment:", error); }
  await require("./calendarService").autoSyncStudentSchedule({ studentId: student._id, userId: recipient });
};

module.exports = { getNormalBachelorProject, changeNormalBachelorProject };
