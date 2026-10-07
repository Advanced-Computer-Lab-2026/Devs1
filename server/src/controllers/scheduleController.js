const {
  getStudentSchedule,
  getStudentRegisteredCourses,
  getStudentCourseDetails,
  getEligibleSwapGroups,
} = require("../services/scheduleService");

// Requirement 31: Get the current term's schedule for a student
const getCurrentSchedule = async (req, res) => {
  try {
    // For students viewing their own schedule, studentId is not provided
    // For advisors/coordinators viewing a student, studentId is in params
    const studentId = req.params.studentId;

    const schedule = await getStudentSchedule(req.user, studentId);
    res.status(200).json(schedule);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load schedule:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the schedule.",
    });
  }
};

// Requirement 32: Student views registered courses and credit hours
const getRegisteredCourses = async (req, res) => {
  try {
    const studentId = req.params.studentId;
    const result = await getStudentRegisteredCourses(req.user, studentId);
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load registered courses:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load registered courses.",
    });
  }
};

// Requirement 33: Student views lecture, tutorial, and lab details for a registered course
const getCourseDetails = async (req, res) => {
  try {
    const { courseId } = req.params;
    const studentId = req.params.studentId;
    const result = await getStudentCourseDetails(req.user, courseId, studentId);
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load course details:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load course details.",
    });
  }
};

// Requirement 34: Student views eligible destination groups for whole-schedule swap
const getEligibleSwapGroupsList = async (req, res) => {
  try {
    const studentId = req.params.studentId;
    const result = await getEligibleSwapGroups(req.user, studentId);
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load eligible swap groups:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load eligible swap groups.",
    });
  }
};

module.exports = {
  getCurrentSchedule,
  getRegisteredCourses,
  getCourseDetails,
  getEligibleSwapGroupsList,
};
