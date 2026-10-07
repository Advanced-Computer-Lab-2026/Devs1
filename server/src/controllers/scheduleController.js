const {
  getStudentSchedule,
  getStudentRegisteredCourses,
  getProcessedScheduleForDownload,
} = require("../services/scheduleService");
const { renderSchedulePdf } = require("../services/schedulePdfService");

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

// Requirement 49: the signed-in student downloads their own processed schedule.
const downloadSchedulePdf = async (req, res) => {
  try {
    const schedule = await getProcessedScheduleForDownload(req.user);
    const pdf = await renderSchedulePdf(schedule);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="schedule-${schedule.studentGucId}.pdf"`);
    res.setHeader("Content-Length", pdf.length);
    res.status(200).send(pdf);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to generate schedule PDF:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to generate the schedule PDF.",
    });
  }
};

module.exports = {
  getCurrentSchedule,
  getRegisteredCourses,
  downloadSchedulePdf,
};
