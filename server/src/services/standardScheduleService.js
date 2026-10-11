const mongoose = require("mongoose");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const Schedule = require("../models/Schedule");
const Student = require("../models/Student");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const {
  validateStandardScheduleTemplateData,
  httpError,
} = require("../validators/standardScheduleValidator");

const checkCoordinatorRole = (user) => {
  if (!user || user.role !== "COORDINATOR") {
    throw httpError(403, "Only coordinators are authorized to perform this operation.");
  }
};

/**
 * Requirement 28: Coordinator creates a standard schedule template for NORMAL students.
 */
const createTemplate = async (coordinatorUser, data) => {
  checkCoordinatorRole(coordinatorUser);

  const validated = await validateStandardScheduleTemplateData(data);

  const template = new StandardScheduleTemplate(validated);
  await template.save();

  return StandardScheduleTemplate.findById(template._id)
    .populate("academicTerm")
    .populate("courses.course")
    .populate("courses.courseOffering");
};

/**
 * Requirement 29: Coordinator updates an existing standard schedule template.
 * Protects already processed student schedules: if students are assigned to this published template,
 * destructive course/offering modifications and unpublishing are blocked.
 */
const updateTemplate = async (coordinatorUser, templateId, data) => {
  checkCoordinatorRole(coordinatorUser);

  if (!mongoose.Types.ObjectId.isValid(templateId)) {
    throw httpError(400, "Invalid template ID.");
  }

  const template = await StandardScheduleTemplate.findById(templateId);
  if (!template) {
    throw httpError(404, "Standard schedule template not found.");
  }

  // Check if students have processed schedules referencing this template
  const assignedStudentCount = await Schedule.countDocuments({
    standardScheduleTemplate: templateId,
  });

  if (assignedStudentCount > 0) {
    const parseGroupNumber = (value) => {
      const numericValue = Number(value);
      if (Number.isFinite(numericValue) && numericValue > 0) {
        return numericValue;
      }
      const match = String(value || "").match(/\d+/);
      return match ? Number(match[0]) : NaN;
    };
    const incomingGroupNumber = parseGroupNumber(
      data.groupNumber !== undefined ? data.groupNumber : data.studyGroup
    );
    const currentGroupNumber = parseGroupNumber(
      template.groupNumber || template.studyGroup
    );

    if (
      Number.isFinite(incomingGroupNumber) &&
      incomingGroupNumber !== currentGroupNumber
    ) {
      throw httpError(
        400,
        `Cannot change this template's study group because ${assignedStudentCount} student(s) currently have processed schedules linked to Group ${currentGroupNumber}. Reassign those students before changing the group.`
      );
    }

    // Unpublishing protection
    if (data.publicationStatus && data.publicationStatus === "DRAFT" && template.publicationStatus === "PUBLISHED") {
      throw httpError(
        400,
        `Cannot unpublish this template because ${assignedStudentCount} student(s) currently have processed schedules linked to it.`
      );
    }

    // Courses / group mutation protection
    if (data.courses) {
      const existingEntriesJson = JSON.stringify(
        template.courses.map((e) => ({
          course: String(e.course),
          offering: String(e.courseOffering),
          lec: e.lectureGroupNumber,
          tut: e.tutorialGroupNumber,
          lab: e.labGroupNumber,
        }))
      );
      const incomingEntriesJson = JSON.stringify(
        data.courses.map((e) => ({
          course: String(e.course),
          offering: String(e.courseOffering),
          lec: e.lectureGroupNumber !== undefined ? Number(e.lectureGroupNumber) : undefined,
          tut: e.tutorialGroupNumber !== undefined ? Number(e.tutorialGroupNumber) : undefined,
          lab: e.labGroupNumber !== undefined ? Number(e.labGroupNumber) : undefined,
        }))
      );

      if (existingEntriesJson !== incomingEntriesJson) {
        throw httpError(
          400,
          `Cannot modify courses or group assignments on this template because ${assignedStudentCount} student(s) already have processed schedules from it. Historical student schedules must remain intact.`
        );
      }
    }
  }

  const validated = await validateStandardScheduleTemplateData(data, templateId);

  template.major = validated.major;
  template.semester = validated.semester;
  template.studyGroup = validated.studyGroup;
  template.groupNumber = validated.groupNumber;
  template.name = validated.name;
  template.publicationStatus = validated.publicationStatus;
  template.courses = validated.courses;
  template.registeredCreditHours = validated.registeredCreditHours;

  await template.save();

  return StandardScheduleTemplate.findById(template._id)
    .populate("academicTerm")
    .populate("courses.course")
    .populate("courses.courseOffering");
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
        .select("_id student")
        .session(session)
        .lean();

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
      if (scheduleIds.length > 0) {
        const deletion = await Schedule.deleteMany({
          _id: { $in: scheduleIds },
        }).session(session);
        deletedSchedules = deletion.deletedCount || 0;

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
  await validateStandardScheduleTemplateData(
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

  // 7. Find or initialize Schedule for this student in the current term
  let schedule = await Schedule.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  });

  const scheduleEntries = template.courses.map((entry) => ({
    course: entry.course,
    courseOffering: entry.courseOffering,
    lectureGroupNumber: entry.lectureGroupNumber,
    tutorialGroupNumber: entry.tutorialGroupNumber,
    labGroupNumber: entry.labGroupNumber,
    creditHours: entry.creditHours,
    isMandatory: true,
    addedThroughExtraHours: false,
  }));

  if (!schedule) {
    schedule = new Schedule({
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
    // Reassignment: updates active assignment cleanly without corrupting history
    schedule.scheduleType = "STANDARD";
    schedule.status = "PROCESSED";
    schedule.standardScheduleTemplate = template._id;
    schedule.entries = scheduleEntries;
    schedule.registeredCreditHours = template.registeredCreditHours;
    schedule.processedAt = new Date();
    schedule.lastUpdatedBy = coordinatorUser.id;
    schedule.version = (schedule.version || 1) + 1;
  }

  await schedule.save();

  // 8. Update student's studyGroup
  student.studyGroup = template.studyGroup;
  await student.save();

  return {
    studentId: student.studentId,
    studentName: student.user?.fullName || "",
    studyGroup: student.studyGroup,
    scheduleId: String(schedule._id),
    status: schedule.status,
    registeredCreditHours: schedule.registeredCreditHours,
    templateId: String(template._id),
    templateName: template.name,
  };
};

module.exports = {
  createTemplate,
  updateTemplate,
  listTemplates,
  getTemplateById,
  deleteTemplate,
  assignNormalStudent,
};
