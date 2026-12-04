const mongoose = require("mongoose");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const Schedule = require("../models/Schedule");
const Student = require("../models/Student");
const WholeScheduleSwapRequest = require("../models/WholeScheduleSwapRequest");
const User = require("../models/User");
const CourseOffering = require("../models/CourseOffering");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { notifyStudentOnScheduleProcessed, notifyAffectedUsers } = require("./notificationService");
const { recordScheduleActivity } = require("./scheduleActivityService");
const {
  validateStandardScheduleTemplateData,
  httpError,
} = require("../validators/standardScheduleValidator");

const checkCoordinatorRole = (user) => {
  if (!user || user.role !== "COORDINATOR") {
    throw httpError(403, "Only coordinators are authorized to perform this operation.");
  }
};

const saveTemplateOrReportDuplicate = async (template, details, session = null) => {
  try {
    await template.save(session ? { session } : undefined);
  } catch (error) {
    if (error?.code === 11000) {
      throw httpError(
        409,
        `A template already exists for ${details.major} Semester ${details.semester} Study Group ${details.studyGroup} with the selected lecture/tutorial/lab groups in this academic term.`
      );
    }
    throw error;
  }
};

const assignedCountKey = (offeringId, type, major, groupNumber) =>
  `${offeringId}|${type}|${major || ""}|${Number(groupNumber)}`;

const legacyAssignedCountKey = (offeringId, type, groupNumber) =>
  `${offeringId}|${type}|${Number(groupNumber)}`;

// Rebuild counts from every schedule that currently holds a group selection.
// Advising drafts reserve their selected seats too, so a standard-schedule
// assignment must preserve those reservations while checking the replacement.
const synchronizeOfferingAssignedCounts = async ({
  academicTermId,
  offeringIds,
  session,
  replacement,
  checkCapacity = false,
}) => {
  const uniqueOfferingIds = [...new Set((offeringIds || []).map(String).filter(Boolean))];
  if (uniqueOfferingIds.length === 0) return;

  let offeringQuery = CourseOffering.find({ _id: { $in: uniqueOfferingIds } });
  if (session) offeringQuery = offeringQuery.session(session);
  const offerings = await offeringQuery;
  if (offerings.length === 0) return;

  let scheduleQuery = Schedule.find({
    academicTerm: academicTermId,
    "entries.courseOffering": { $in: uniqueOfferingIds },
  }).select(
    "student standardScheduleTemplate entries.courseOffering entries.lectureGroupNumber entries.tutorialGroupNumber entries.labGroupNumber"
  );
  if (session) scheduleQuery = scheduleQuery.session(session);
  const schedules = await scheduleQuery.populate("standardScheduleTemplate", "major").lean();

  const replacementStudentId = replacement
    ? String(replacement.studentId)
    : null;
  const studentIds = [
    ...new Set([
      ...schedules.map((schedule) => String(schedule.student)),
      ...(replacementStudentId ? [replacementStudentId] : []),
    ]),
  ];
  let students = [];
  if (studentIds.length > 0) {
    let studentQuery = Student.find({ _id: { $in: studentIds } }).select("_id major");
    if (session) studentQuery = studentQuery.session(session);
    students = await studentQuery.lean();
  }
  const majorByStudent = new Map(
    students.map((student) => [String(student._id), student.major])
  );
  if (replacementStudentId) {
    majorByStudent.set(replacementStudentId, replacement.major);
  }

  const schedulesToCount = schedules.filter(
    (schedule) => String(schedule.student) !== replacementStudentId
  );
  if (replacement) {
    schedulesToCount.push({
      student: replacementStudentId,
      entries: replacement.entries,
    });
  }

  const majorCounts = new Map();
  const legacyCounts = new Map();
  const countedSeats = new Set();
  schedulesToCount.forEach((schedule) => {
    const studentId = String(schedule.student);
    const major = schedule.standardScheduleTemplate?.major || majorByStudent.get(studentId);
    (schedule.entries || []).forEach((entry) => {
      const offeringId = String(entry.courseOffering);
      if (!uniqueOfferingIds.includes(offeringId)) return;

      [
        ["LECTURE", entry.lectureGroupNumber],
        ["TUTORIAL", entry.tutorialGroupNumber],
        ["LAB", entry.labGroupNumber],
      ].forEach(([type, groupNumber]) => {
        const number = Number(groupNumber);
        if (!Number.isInteger(number) || number < 1) return;

        const seatKey = `${offeringId}|${studentId}|${major || ""}|${type}|${number}`;
        if (countedSeats.has(seatKey)) return;
        countedSeats.add(seatKey);

        const majorKey = assignedCountKey(offeringId, type, major, number);
        majorCounts.set(majorKey, (majorCounts.get(majorKey) || 0) + 1);
        const legacyKey = legacyAssignedCountKey(offeringId, type, number);
        legacyCounts.set(legacyKey, (legacyCounts.get(legacyKey) || 0) + 1);
      });
    });
  });

  for (const offering of offerings) {
    for (const group of offering.groups || []) {
      const count = group.major
        ? majorCounts.get(
            assignedCountKey(
              String(offering._id),
              group.type,
              group.major,
              group.groupNumber
            )
          ) || 0
        : legacyCounts.get(
            legacyAssignedCountKey(
              String(offering._id),
              group.type,
              group.groupNumber
            )
          ) || 0;

      if ((replacement || checkCapacity) && count > Number(group.maximumCapacity || 0)) {
        throw httpError(
          409,
          `${group.major ? `${group.major} ` : ""}${group.type.toLowerCase()} group ${group.groupNumber} is full (${count}/${group.maximumCapacity} students).`
        );
      }
      group.assignedStudentCount = count;
    }
    await offering.save(session ? { session } : undefined);
  }
};

/**
 * Requirement 28: Coordinator creates a standard schedule template for NORMAL students.
 */
const createTemplate = async (coordinatorUser, data) => {
  checkCoordinatorRole(coordinatorUser);

  const validated = await validateStandardScheduleTemplateData(data);

  const template = new StandardScheduleTemplate(validated);
  await saveTemplateOrReportDuplicate(template, validated);

  return StandardScheduleTemplate.findById(template._id)
    .populate("academicTerm")
    .populate("courses.course")
    .populate("courses.courseOffering");
};

/** Update the template and its processed schedules as one unit. */
const updateTemplate = async (coordinatorUser, templateId, data) => {
  checkCoordinatorRole(coordinatorUser);
  if (!mongoose.Types.ObjectId.isValid(templateId)) throw httpError(400, "Invalid template ID.");
  const session = await mongoose.startSession();
  let recipientUserIds = [];
  try {
    await session.withTransaction(async () => {
      recipientUserIds = [];
      const template = await StandardScheduleTemplate.findById(templateId).select("+templateIdentityKey").session(session);
      if (!template) throw httpError(404, "Standard schedule template not found.");
      const schedules = await Schedule.find({ standardScheduleTemplate: templateId }).session(session);
      if (schedules.length && data.confirmAssignedSchedules !== true) {
        const error = httpError(409, "Confirm the update to assigned student schedules before saving.");
        error.assignedStudentsCount = schedules.length;
        throw error;
      }
      if (schedules.length && (String(data.academicTerm) !== String(template.academicTerm) || data.publicationStatus !== "PUBLISHED")) {
        throw httpError(409, "An assigned template must remain published in its existing academic term.");
      }
      const validated = await validateStandardScheduleTemplateData(data, templateId, session);
      const students = await Student.find({ _id: { $in: schedules.map((schedule) => schedule.student) } }).session(session);
      const studentById = new Map(students.map((student) => [String(student._id), student]));
      for (const schedule of schedules) {
        if (studentById.get(String(schedule.student))?.studentType !== "NORMAL" ||
            schedule.scheduleType !== "STANDARD" || schedule.status !== "PROCESSED" ||
            schedule.bachelorProject || String(schedule.academicTerm) !== String(template.academicTerm)) {
          throw httpError(409, "Only processed normal-student course schedules can be updated through this template.");
        }
      }
      const scheduleChanged = template.templateIdentityKey !== validated.templateIdentityKey ||
        Number(template.registeredCreditHours) !== validated.registeredCreditHours;
      const offeringIds = [...new Set([
        ...schedules.flatMap((schedule) => schedule.entries.map((entry) => String(entry.courseOffering))),
        ...validated.courses.map((entry) => String(entry.courseOffering)),
      ])];
      const previousMajor = template.major;
      Object.assign(template, validated);
      // Serialize edits with assignments, including edits that only change the title.
      template.increment();
      await saveTemplateOrReportDuplicate(template, validated, session);
      const staff = schedules.length && await User.findById(coordinatorUser.id).session(session);
      const currentTerm = schedules.length ? await getCurrentActiveAcademicTerm(new Date(), session) : null;
      for (const schedule of schedules) {
        const student = studentById.get(String(schedule.student));
        schedule.entries = validated.courses.map((entry) => ({ ...entry, isMandatory: true, addedThroughExtraHours: false }));
        schedule.registeredCreditHours = validated.registeredCreditHours;
        schedule.version = Number(schedule.version || 1) + 1;
        schedule.lastUpdatedBy = coordinatorUser.id;
        schedule.processedAt = new Date();
        await schedule.save({ session });
        // Academic major and currentSemester deliberately remain unchanged.
        // Historical template edits must not overwrite a current-term group.
        if (String(currentTerm?._id) === String(schedule.academicTerm)) {
          student.studyGroup = validated.studyGroup;
          await student.save({ session });
        }
        await recordScheduleActivity({
          student: student._id, schedule: schedule._id, action: "PROCESSED",
          scheduleVersion: schedule.version,
          staff: { user: staff._id, fullName: staff.fullName, email: staff.email, role: staff.role },
          session,
        });
      }
      if (schedules.length) {
        await synchronizeOfferingAssignedCounts({ academicTermId: template.academicTerm, offeringIds, session, checkCapacity: true });
      }
      if (scheduleChanged) {
        // Snapshots describe the old schedule. Preserve their history and prevent
        // deadline extensions from reviving requests invalidated by this edit.
        const requests = await WholeScheduleSwapRequest.find({
          academicTerm: template.academicTerm,
          $or: [{ currentTemplate: template._id }, { resultingTemplate: template._id }, { "desiredScheduleSnapshots.template": template._id },
            { "desiredScheduleSnapshots.compatibleTemplates": template._id }],
        }).session(session);
        for (const request of requests) {
          // Preserve the major used by historical snapshots before changing
          // how their template resolves identically numbered component groups.
          if (String(request.currentTemplate) === String(template._id)) {
            request.currentScheduleSnapshot.forEach((entry) => { entry.groupMajor ||= previousMajor; });
          }
          if (String(request.resultingTemplate) === String(template._id)) {
            request.resultingScheduleSnapshot.forEach((entry) => { entry.groupMajor ||= previousMajor; });
          }
          for (const option of request.desiredScheduleSnapshots) {
            if (String(option.template) === String(template._id)) {
              option.entries.forEach((entry) => { entry.groupMajor ||= previousMajor; });
            }
          }
          if (!["OPEN", "EXPIRED"].includes(request.status)) {
            await request.save({ session });
            continue;
          }
          request.status = "EXPIRED";
          request.expiredAt = new Date();
          request.invalidatedAt = new Date();
          for (const option of request.desiredScheduleSnapshots) {
            if (option.status === "OPEN") {
              option.status = "EXPIRED";
              option.resolvedAt = new Date();
              option.resolutionNote = "A selected schedule template was updated. Submit a new swap request.";
            }
          }
          await request.save({ session });
        }
      }
      recipientUserIds = students.map((student) => student.user);
    });
  } finally {
    await session.endSession();
  }
  if (recipientUserIds.length) {
    try {
      await notifyAffectedUsers({ actorUserId: coordinatorUser.id, recipientUserIds,
        type: "STANDARD_SCHEDULE_TEMPLATE_UPDATED", title: "Standard schedule updated",
        message: "Your assigned schedule template was updated. Review your weekly schedule for the latest courses and times. Your academic major and semester have not changed." });
    } catch (error) { console.error("Failed to announce template update:", error); }
    await require("./calendarService").autoSyncStudentsSchedules(recipientUserIds.map((userId) => ({ userId })));
  }
  return StandardScheduleTemplate.findById(templateId)
    .populate("academicTerm").populate("courses.course").populate("courses.courseOffering");
};

/**
 * List standard schedule templates with optional filters.
 */
const listTemplates = async (filters = {}) => {
  const query = {};

  if (filters.academicTerm) {
    query.academicTerm = filters.academicTerm;
  }
  if (filters.major) {
    query.major = filters.major.toUpperCase();
  }
  if (filters.semester) {
    query.semester = Number(filters.semester);
  }
  if (filters.publicationStatus) {
    query.publicationStatus = filters.publicationStatus.toUpperCase();
  }
  if (filters.studyGroup) {
    query.studyGroup = String(filters.studyGroup).trim();
  }

  const templates = await StandardScheduleTemplate.find(query)
    .populate("academicTerm")
    .populate("courses.course")
    .populate("courses.courseOffering")
    .sort({ semester: 1, groupNumber: 1, createdAt: -1 })
    .lean();

  const templateIds = templates.map((template) => template._id);
  const assignmentCounts = await Schedule.aggregate([
    {
      $match: {
        standardScheduleTemplate: { $in: templateIds },
      },
    },
    {
      $group: {
        _id: "$standardScheduleTemplate",
        count: { $sum: 1 },
      },
    },
  ]);
  const countByTemplateId = new Map(
    assignmentCounts.map((entry) => [String(entry._id), entry.count])
  );

  return templates.map((template) => ({
    ...template,
    assignedStudentsCount: countByTemplateId.get(String(template._id)) || 0,
  }));
};

/**
 * Get a single standard schedule template by ID.
 */
const getTemplateById = async (templateId) => {
  if (!mongoose.Types.ObjectId.isValid(templateId)) {
    throw httpError(400, "Invalid template ID.");
  }

  const template = await StandardScheduleTemplate.findById(templateId)
    .populate("academicTerm")
    .populate("courses.course")
    .populate("courses.courseOffering")
    .lean();

  if (!template) {
    throw httpError(404, "Standard schedule template not found.");
  }

  return template;
};

/**
 * Delete a standard template and the NORMAL-student schedules assigned from it.
 * Templates are only created for NORMAL students. If an unexpected advising
 * or other schedule is linked to one, refuse the delete instead of orphaning
 * that schedule or deleting the wrong student's data.
 */
const deleteTemplate = async (coordinatorUser, templateId) => {
  checkCoordinatorRole(coordinatorUser);

  if (!mongoose.Types.ObjectId.isValid(templateId)) {
    throw httpError(400, "Invalid template ID.");
  }

  const session = await mongoose.startSession();
  let deletedSchedules = 0;
  let affectedStudentIds = [];

  try {
    await session.withTransaction(async () => {
      const template = await StandardScheduleTemplate.findById(templateId)
        .session(session)
        .lean();
      if (!template) {
        throw httpError(404, "Standard schedule template not found.");
      }

      const assignedSchedules = await Schedule.find({
        standardScheduleTemplate: template._id,
      })
        .select("_id student entries.courseOffering bachelorProject")
        .session(session)
        .lean();

      if (assignedSchedules.some((schedule) => schedule.bachelorProject)) {
        throw httpError(409, "Remove assigned bachelor projects before deleting this schedule template.");
      }
      if (assignedSchedules.length > 0) {
        const studentIds = assignedSchedules.map((schedule) => schedule.student);
        const students = await Student.find({ _id: { $in: studentIds } })
          .select("studentType")
          .session(session)
          .lean();
        const studentTypeById = new Map(
          students.map((student) => [String(student._id), student.studentType])
        );
        const nonNormalSchedules = assignedSchedules.filter(
          (schedule) => studentTypeById.get(String(schedule.student)) !== "NORMAL"
        );

        if (nonNormalSchedules.length > 0) {
          throw httpError(
            409,
            "This template has a schedule linked to a non-NORMAL student. The template was not deleted."
          );
        }
      }

      const scheduleIds = assignedSchedules.map((schedule) => schedule._id);
      affectedStudentIds = assignedSchedules.map((schedule) => schedule.student);
      if (scheduleIds.length > 0) {
        const deletion = await Schedule.deleteMany({
          _id: { $in: scheduleIds },
        }).session(session);
        deletedSchedules = deletion.deletedCount || 0;

        const offeringIds = [
          ...new Set(
            assignedSchedules.flatMap((schedule) =>
              (schedule.entries || []).map((entry) => String(entry.courseOffering))
            )
          ),
        ];
        await synchronizeOfferingAssignedCounts({
          academicTermId: template.academicTerm,
          offeringIds,
          session,
        });

        // Remove the stale profile-level group assignment only when the
        // student has no other standard schedule left. This keeps a newer or
        // separately assigned standard schedule authoritative.
        const remainingStandardSchedules = await Schedule.find({
          student: { $in: assignedSchedules.map((schedule) => schedule.student) },
          scheduleType: "STANDARD",
        })
          .select("student")
          .session(session)
          .lean();
        const studentsWithAnotherStandardSchedule = new Set(
          remainingStandardSchedules.map((schedule) => String(schedule.student))
        );
        const studentsToUnlink = assignedSchedules
          .map((schedule) => schedule.student)
          .filter(
            (studentId, index, ids) =>
              ids.findIndex((id) => String(id) === String(studentId)) === index &&
              !studentsWithAnotherStandardSchedule.has(String(studentId))
          );

        if (studentsToUnlink.length > 0) {
          await Student.updateMany(
            {
              _id: { $in: studentsToUnlink },
              studentType: "NORMAL",
              studyGroup: template.studyGroup,
            },
            { $unset: { studyGroup: 1 } }
          ).session(session);
        }
      }

      await StandardScheduleTemplate.deleteOne({ _id: template._id }).session(session);
    });
  } finally {
    await session.endSession();
  }

  if (affectedStudentIds.length) {
    try {
      const students = await Student.find({ _id: { $in: affectedStudentIds } }).select("user").lean();
      await notifyAffectedUsers({ actorUserId: coordinatorUser.id, recipientUserIds: students.map((student) => student.user),
        type: "STANDARD_SCHEDULE_REMOVED", title: "Standard schedule removed",
        message: "Your assigned standard schedule was removed. Contact the coordinator for your new assignment." });
    } catch (error) { console.error("Failed to announce standard schedule removal:", error); }
  }

  return {
    message: "Template and linked NORMAL-student schedules deleted successfully.",
    deletedSchedules,
  };
};

/**
 * Requirement 30: Coordinator assigns or reassigns a NORMAL student to a standard schedule group.
 * Generates or updates the student's schedule with PROCESSED status from the group's published template.
 */
const assignNormalStudent = async (coordinatorUser, studentId, templateId) => {
  checkCoordinatorRole(coordinatorUser);

  if (!studentId) {
    throw httpError(400, "Student identifier is required.");
  }
  if (!templateId || !mongoose.Types.ObjectId.isValid(templateId)) {
    throw httpError(400, "Valid template ID is required.");
  }

  // 1. Resolve student by ObjectId or GUC studentId
  let student;
  if (mongoose.Types.ObjectId.isValid(studentId)) {
    student = await Student.findById(studentId).populate("user", "fullName email");
  }
  if (!student) {
    student = await Student.findOne({ studentId }).populate("user", "fullName email");
  }
  if (!student) {
    throw httpError(404, `Student ${studentId} was not found.`);
  }

  // 2. Enforce: Only NORMAL students can be assigned through this feature
  if (student.studentType !== "NORMAL") {
    throw httpError(
      403,
      "Only NORMAL students can be assigned to standard schedule groups. Advising students must follow the advising schedule workflow."
    );
  }

  if (student.enrollmentStatus !== "ACTIVE") {
    throw httpError(400, "Cannot assign schedules to inactive students.");
  }

  // 3. Resolve template
  const template = await StandardScheduleTemplate.findById(templateId);
  if (!template) {
    throw httpError(404, "Standard schedule template not found.");
  }

  // 4. Must be PUBLISHED
  if (template.publicationStatus !== "PUBLISHED") {
    throw httpError(
      400,
      "Only PUBLISHED standard schedule templates can be assigned to students."
    );
  }

  // Revalidate legacy templates at assignment time as well as at creation and
  // edit time. This prevents an old template from bypassing current catalogue
  // season and published-offering rules.
  const validatedTemplate = await validateStandardScheduleTemplateData(
    {
      academicTerm: template.academicTerm,
      major: template.major,
      semester: template.semester,
      studyGroup: template.studyGroup,
      groupNumber: template.groupNumber,
      courses: template.courses,
      publicationStatus: template.publicationStatus,
      name: template.name,
    },
    template._id
  );

  // 5. Must match student's major and current semester
  if (student.major !== template.major || Number(student.currentSemester) !== Number(template.semester)) {
    throw httpError(
      400,
      `Template constraints mismatch: student is ${student.major} Semester ${student.currentSemester}, but template is for ${template.major} Semester ${template.semester}.`
    );
  }

  // 6. Must belong to current active academic term
  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set.");
  }
  if (String(template.academicTerm) !== String(currentTerm._id)) {
    throw httpError(
      400,
      "Selected template belongs to a different academic term than the currently active term."
    );
  }

  // 7. Prepare the student's course entries. Group counts, capacity checks,
  // schedule assignment, and the student's study group update commit together.
  const scheduleEntries = validatedTemplate.courses.map((entry) => ({
    course: entry.course,
    courseOffering: entry.courseOffering,
    lectureGroupNumber: entry.lectureGroupNumber,
    tutorialGroupNumber: entry.tutorialGroupNumber,
    labGroupNumber: entry.labGroupNumber,
    creditHours: entry.creditHours,
    isMandatory: true,
    addedThroughExtraHours: false,
  }));
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const locked = await StandardScheduleTemplate.updateOne(
        { _id: template._id, __v: template.__v }, { $inc: { __v: 1 } }, { session, runValidators: true }
      );
      if (!locked.modifiedCount) throw httpError(409, "The selected template changed. Reload it before assigning the schedule.");
      let scheduleQuery = Schedule.findOne({
        student: student._id,
        academicTerm: currentTerm._id,
      });
      if (typeof scheduleQuery.session === "function") {
        scheduleQuery = scheduleQuery.session(session);
      }
      const schedule = await scheduleQuery;
      if (schedule?.bachelorProject) {
        throw httpError(409, "Remove the student's bachelor project before assigning a course schedule.");
      }
      const offeringIds = [
        ...new Set([
          ...(schedule?.entries || []).map((entry) => String(entry.courseOffering)),
          ...scheduleEntries.map((entry) => String(entry.courseOffering)),
        ]),
      ];

      await synchronizeOfferingAssignedCounts({
        academicTermId: currentTerm._id,
        offeringIds,
        session,
        replacement: {
          studentId: student._id,
          major: student.major,
          entries: scheduleEntries,
        },
      });

      let assignedSchedule = schedule;
      if (!assignedSchedule) {
        assignedSchedule = new Schedule({
          student: student._id,
          academicTerm: currentTerm._id,
          scheduleType: "STANDARD",
          status: "PROCESSED",
          standardScheduleTemplate: template._id,
          entries: scheduleEntries,
          registeredCreditHours: template.registeredCreditHours,
          processedAt: new Date(),
          lastUpdatedBy: coordinatorUser.id,
          version: 1,
        });
      } else {
        // Reassignment replaces the student's old course groups in the same
        // transaction that moves their assigned seats.
        assignedSchedule.scheduleType = "STANDARD";
        assignedSchedule.status = "PROCESSED";
        assignedSchedule.standardScheduleTemplate = template._id;
        assignedSchedule.entries = scheduleEntries;
        assignedSchedule.registeredCreditHours = template.registeredCreditHours;
        assignedSchedule.processedAt = new Date();
        assignedSchedule.lastUpdatedBy = coordinatorUser.id;
        assignedSchedule.version = (assignedSchedule.version || 1) + 1;
      }

      await assignedSchedule.save({ session });

      student.studyGroup = template.studyGroup;
      await student.save({ session });

      result = {
        studentId: student.studentId,
        studentName: student.user?.fullName || "",
        studyGroup: student.studyGroup,
        scheduleId: String(assignedSchedule._id),
        status: assignedSchedule.status,
        registeredCreditHours: assignedSchedule.registeredCreditHours,
        version: assignedSchedule.version || 1,
        templateId: String(template._id),
        templateName: template.name,
      };
    });
  } finally {
    await session.endSession();
  }

  // Requirement 126: Record schedule activity log for audit and CSV export
  if (result && student) {
    try {
      const staffDoc = await User.findById(coordinatorUser.id || coordinatorUser._id)
        .select("fullName email role")
        .lean();
      await recordScheduleActivity({
        student: student._id,
        schedule: result.scheduleId,
        action: "PROCESSED",
        scheduleVersion: result.version || 1,
        staff: {
          id: coordinatorUser.id || coordinatorUser._id,
          fullName: staffDoc?.fullName || coordinatorUser.fullName || "System Coordinator",
          email: staffDoc?.email || coordinatorUser.email || "coordinator@guc.edu.eg",
          role: coordinatorUser.role || "COORDINATOR",
        },
      });
    } catch (actErr) {
      console.error("Failed to record schedule activity:", actErr);
    }
  }

  // Requirement 117: Student receives notification when their schedule is processed
  if (result && student) {
    try {
      await notifyStudentOnScheduleProcessed({
        studentObjectId: student._id,
        scheduleId: result.scheduleId,
        termSeason: currentTerm?.season,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on processed schedule:", notifErr);
    }
    await require("./calendarService").autoSyncStudentSchedule({ studentId: student._id, userId: student.user?._id || student.user });
  }

  return result;
};

module.exports = {
  createTemplate,
  updateTemplate,
  listTemplates,
  getTemplateById,
  deleteTemplate,
  assignNormalStudent,
  synchronizeOfferingAssignedCounts,
};
