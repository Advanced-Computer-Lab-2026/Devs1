const Course = require("../models/Course");

const createCourse = async (courseData) => {
  const existing = await Course.findOne({ code: courseData.code });
  if (existing) {
    const error = new Error(`Course with code "${courseData.code}" already exists.`);
    error.statusCode = 409;
    throw error;
  }

  const course = new Course(courseData);
  await course.save();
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
    const searchRegex = new RegExp(filters.search.trim(), "i");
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
    const existing = await Course.findOne({
      _id: { $ne: courseId },
      code: updateData.code,
    });
    if (existing) {
      const error = new Error(`Course with code "${updateData.code}" already exists.`);
      error.statusCode = 409;
      throw error;
    }
  }

  // Prevent course from referencing itself as prerequisite
  if (updateData.prerequisites && updateData.prerequisites.includes(courseId.toString())) {
    const error = new Error("A course cannot list itself as a prerequisite.");
    error.statusCode = 400;
    throw error;
  }

  const updated = await Course.findByIdAndUpdate(
    courseId,
    { $set: updateData },
    { new: true, runValidators: true }
  ).populate("prerequisites", "code name creditHours");

  if (!updated) {
    const error = new Error("Course not found.");
    error.statusCode = 404;
    throw error;
  }

  return updated;
};

const deleteCourse = async (courseId) => {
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
  createCourse,
  getAllCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
};
