const {
  getStudentSchedule,
  getStudentRegisteredCourses,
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

module.exports = {
  getCurrentSchedule,
  getRegisteredCourses,
};
