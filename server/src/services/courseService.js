const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const Schedule = require("../models/Schedule");
const AcademicRecord = require("../models/AcademicRecord");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const { notifyAffectedUsers } = require("./notificationService");
const { normalizeCourseCode, courseCodeKey } = require("../utils/courseCode");

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const announceLinkedCourseUpdate = async (courseId, code) => {
  try {
    const imported = Array.isArray(courseId);
    const courseFilter = imported ? { $in: courseId } : courseId;
    const [scheduled, recorded] = await Promise.all([
      Schedule.find({ "entries.course": courseFilter }).distinct("student"),
      AcademicRecord.find({ course: courseFilter }).distinct("student"),
    ]);
    const studentIds = [...new Set([...scheduled, ...recorded].map(String))];
    if (!studentIds.length) return;
    const [students, assignments] = await Promise.all([
      Student.find({ _id: { $in: studentIds } }).select("user").lean(),
      AdvisorAssignment.find({ student: { $in: studentIds }, status: "ACTIVE" }).select("advisor").lean(),
    ]);
    const advisors = assignments.length ? await Advisor.find({ _id: { $in: assignments.map((item) => item.advisor) } }).select("user").lean() : [];
    await notifyAffectedUsers({ recipientUserIds: [...students.map((student) => student.user), ...advisors.map((advisor) => advisor.user)],
      type: "LINKED_COURSE_UPDATED", title: imported ? "Linked courses updated" : "Course details updated",
      message: imported ? "Courses in linked schedules or academic records were updated in the catalogue."
        : `The details for ${code} were updated in the course catalogue.`,
      ...(!imported ? { relatedEntity: { entityType: "Course", entityId: courseId } } : {}) });
  } catch (error) { console.error("Failed to announce linked course update:", error); }
};

const findCourseWithCodeKey = async (code, excludeId = null) => {
  const key = courseCodeKey(code);
  const courses = await Course.find(excludeId ? { _id: { $ne: excludeId } } : {})
    .select("code")
    .lean();
  return courses.find((course) => courseCodeKey(course.code) === key) || null;
};

const validatePrerequisites = async (prerequisites, courseId = null) => {
  if (!prerequisites) return;
  const ids = prerequisites.map(String);
  if (new Set(ids).size !== ids.length) {
    const error = new Error("A course cannot list the same prerequisite more than once.");
    error.statusCode = 400;
    throw error;
  }
  if (courseId && ids.includes(String(courseId))) {
    const error = new Error("A course cannot list itself as a prerequisite.");
    error.statusCode = 400;
    throw error;
  }
  if (ids.length !== await Course.countDocuments({ _id: { $in: ids } })) {
    const error = new Error("One or more prerequisite courses do not exist.");
    error.statusCode = 400;
    throw error;
  }
};

const createCourse = async (courseData) => {
  courseData = { ...courseData, code: normalizeCourseCode(courseData.code) };
  await validatePrerequisites(courseData.prerequisites);
  const existing = await findCourseWithCodeKey(courseData.code);
  if (existing) {
    const error = new Error(`Course with code "${courseData.code}" already exists.`);
    error.statusCode = 409;
    throw error;
  }

  // Ensure creditHours is calculated as the sum of lectureHours, tutorialHours, and labHours
  if (
    courseData.creditHours === undefined ||
    courseData.creditHours === null ||
    (courseData.lectureHours !== undefined &&
      courseData.tutorialHours !== undefined &&
      courseData.labHours !== undefined)
  ) {
    courseData.creditHours =
      (Number(courseData.lectureHours) || 0) +
      (Number(courseData.tutorialHours) || 0) +
      (Number(courseData.labHours) || 0);
  }

  const course = new Course(courseData);
  try {
    await course.save();
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = error.keyValue?.code || courseData.code;
      const conflict = new Error(`Course with code "${duplicate}" already exists.`);
      conflict.statusCode = 409;
      throw conflict;
    }
    throw error;
  }
  return await Course.findById(course._id).populate("prerequisites", "code name creditHours");
};

const getAllCourses = async (filters = {}) => {
  const query = {};

  if (filters.courseType) {
    query.courseType = filters.courseType.toUpperCase();
  }

  if (filters.major) {
    query.majors = filters.major.toUpperCase();
  }

  if (filters.recommendedSemester) {
    query.recommendedSemester = Number(filters.recommendedSemester);
  }

  if (filters.search) {
    const searchRegex = new RegExp(escapeRegExp(filters.search.trim()), "i");
    query.$or = [{ code: searchRegex }, { name: searchRegex }];
  }

  return await Course.find(query)
    .populate("prerequisites", "code name creditHours")
    .sort({ recommendedSemester: 1, code: 1 });
};

const getCourseById = async (courseId) => {
  const course = await Course.findById(courseId).populate(
    "prerequisites",
    "code name creditHours courseType"
  );
  if (!course) {
    const error = new Error("Course not found.");
    error.statusCode = 404;
    throw error;
  }
  return course;
};

const updateCourse = async (courseId, updateData) => {
  if (updateData.code) {
    updateData = { ...updateData, code: normalizeCourseCode(updateData.code) };
    const existing = await findCourseWithCodeKey(updateData.code, courseId);
    if (existing) {
      const error = new Error(`Course with code "${updateData.code}" already exists.`);
      error.statusCode = 409;
      throw error;
    }
  }

  await validatePrerequisites(updateData.prerequisites, courseId);

  const current = await Course.findById(courseId).lean();
  if (!current) {
    const error = new Error("Course not found.");
    error.statusCode = 404;
    throw error;
  }

  // Validate against the complete post-update document. A partial update must
  // not be able to leave credit hours inconsistent with the contact hours.
  const mergedHours = {
    lectureHours: updateData.lectureHours !== undefined ? updateData.lectureHours : current.lectureHours,
    tutorialHours: updateData.tutorialHours !== undefined ? updateData.tutorialHours : current.tutorialHours,
    labHours: updateData.labHours !== undefined ? updateData.labHours : current.labHours,
  };
  const calculatedCreditHours =
    Number(mergedHours.lectureHours || 0) +
    Number(mergedHours.tutorialHours || 0) +
    Number(mergedHours.labHours || 0);
  if (updateData.creditHours !== undefined && Number(updateData.creditHours) !== calculatedCreditHours) {
    const error = new Error("Credit hours must equal lecture hours plus tutorial hours plus lab hours.");
    error.statusCode = 400;
    throw error;
  }
  updateData = {
    ...updateData,
    ...("lectureHours" in updateData || "tutorialHours" in updateData || "labHours" in updateData
      ? { creditHours: calculatedCreditHours }
      : {}),
  };
  const changed = Object.entries(updateData).some(([key, value]) =>
    JSON.stringify(current[key]) !== JSON.stringify(value));

  let updated;
  try {
    updated = await Course.findByIdAndUpdate(
      courseId,
      { $set: updateData },
      { returnDocument: "after", runValidators: true }
    ).populate("prerequisites", "code name creditHours");
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = error.keyValue?.code || updateData.code;
      const conflict = new Error(`Course with code "${duplicate}" already exists.`);
      conflict.statusCode = 409;
      throw conflict;
    }
    throw error;
  }

  if (!updated) {
    const error = new Error("Course not found.");
    error.statusCode = 404;
    throw error;
  }

  if (changed) await announceLinkedCourseUpdate(updated._id, updated.code);

  return updated;
};

const deleteCourse = async (courseId) => {
  const [offeringCount, templateCount, scheduleCount, recordCount, prerequisiteCount] = await Promise.all([
    CourseOffering.countDocuments({ course: courseId }),
    StandardScheduleTemplate.countDocuments({ "courses.course": courseId }),
    Schedule.countDocuments({ "entries.course": courseId }),
    AcademicRecord.countDocuments({ course: courseId }),
    Course.countDocuments({ prerequisites: courseId }),
  ]);

  const references = offeringCount + templateCount + scheduleCount + recordCount;
  if (references > 0) {
    const error = new Error(
      `Cannot delete this course because it is referenced by ${references} offering, schedule, template or academic record document(s).`
    );
    error.statusCode = 409;
    throw error;
  }

  const deleted = await Course.findByIdAndDelete(courseId);
  if (!deleted) {
    const error = new Error("Course not found.");
    error.statusCode = 404;
    throw error;
  }

  // Clean up references to this deleted course from other courses' prerequisites
  await Course.updateMany(
    { prerequisites: courseId },
    { $pull: { prerequisites: courseId } }
  );

  return deleted;
};

module.exports = {
  announceLinkedCourseUpdate,
  createCourse,
  getAllCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
};
