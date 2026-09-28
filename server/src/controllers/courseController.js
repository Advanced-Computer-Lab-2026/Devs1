const courseService = require("../services/courseService");
const { importCoursesFromCsv } = require("../services/courseImportService");

// Requirement 128. The whole file is validated first; a single invalid row means
// nothing at all is written, and the row level errors are returned so the
// administrator can correct the file.
const importCourses = async (req, res) => {
  const dryRun = req.query.dryRun === "true";

  try {
    const result = await importCoursesFromCsv(req.body.csv, { dryRun });

    if (result.errors.length > 0) {
      return res.status(400).json({
        message:
          "The file was not imported. Correct the errors below and upload it again.",
        result,
      });
    }

    const summary = [
      `${result.created.length} created`,
      `${result.updated.length} updated`,
    ].join(", ");

    return res.status(200).json({
      message: dryRun
        ? `Validation passed. Importing this file would result in ${summary}.`
        : `Imported ${result.totalRows} course(s): ${summary}.`,
      result,
    });
  } catch (error) {
    // A transaction needs a replica set. Say so plainly rather than returning a
    // generic failure, because the fix is a deployment detail.
    if (/transaction numbers are only allowed|replica set/i.test(error.message)) {
      console.error("Course import requires a replica set:", error.message);
      return res.status(500).json({
        message:
          "The import could not be completed because this database cannot run a transaction. A replica set (such as MongoDB Atlas) is required.",
      });
    }

    console.error("Course import failed:", error);
    return res.status(500).json({
      message: "The import failed and nothing was saved. Please try again.",
    });
  }
};

const createCourse = async (req, res) => {
  try {
    const course = await courseService.createCourse(req.body);
    res.status(201).json({
      message: `Course ${course.code} created successfully.`,
      course,
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      message: error.message,
    });
  }
};

const getCourses = async (req, res) => {
  try {
    const courses = await courseService.getAllCourses(req.query);
    res.status(200).json({
      count: courses.length,
      courses,
    });
  } catch (error) {
    res.status(500).json({
      message: error.message || "Failed to retrieve courses.",
    });
  }
};

const getCourseById = async (req, res) => {
  try {
    const course = await courseService.getCourseById(req.params.id);
    res.status(200).json({ course });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
    });
  }
};

const updateCourse = async (req, res) => {
  try {
    const course = await courseService.updateCourse(req.params.id, req.body);
    res.status(200).json({
      message: `Course ${course.code} updated successfully.`,
      course,
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      message: error.message,
    });
  }
};

const deleteCourse = async (req, res) => {
  try {
    const course = await courseService.deleteCourse(req.params.id);
    res.status(200).json({
      message: `Course ${course.code} deleted successfully.`,
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      message: error.message,
    });
  }
};

module.exports = {
  importCourses,
  createCourse,
  getCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
};
