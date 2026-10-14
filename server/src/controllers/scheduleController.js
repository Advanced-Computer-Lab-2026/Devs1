const {
  getStudentSchedule,
  getStudentRegisteredCourses,
  getStudentCourseDetails,
  getEligibleSwapGroups,
  getOpenEligibleSwapRequests,
  getMySwapRequests,
  createSwapRequest,
  completeSwapRequest,
  withdrawSwapRequest,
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

const getOpenEligibleSwapRequestsList = async (req, res) => {
  try {
    res.status(200).json(await getOpenEligibleSwapRequests(req.user));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load eligible swap requests:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to load eligible swap requests." });
  }
};

const getMySwapRequestsList = async (req, res) => {
  try {
    res.status(200).json(await getMySwapRequests(req.user));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load submitted swap requests:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to load submitted swap requests." });
  }
};

const createWholeScheduleSwapRequest = async (req, res) => {
  try {
    const result = await createSwapRequest(req.user, req.validated?.body || req.body);
    res.status(201).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to create whole-schedule swap request:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to submit the swap request." });
  }
};

const completeWholeScheduleSwapRequest = async (req, res) => {
  try {
    res.status(200).json(await completeSwapRequest(req.user, req.params.requestId));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to complete whole-schedule swap request:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to complete the swap request." });
  }
};

const withdrawWholeScheduleSwapRequest = async (req, res) => {
  try {
    res.status(200).json(await withdrawSwapRequest(req.user, req.params.requestId));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to withdraw whole-schedule swap request:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to withdraw the swap request." });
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
  getCourseDetails,
  getEligibleSwapGroupsList,
  getOpenEligibleSwapRequestsList,
  getMySwapRequestsList,
  createWholeScheduleSwapRequest,
  completeWholeScheduleSwapRequest,
  withdrawWholeScheduleSwapRequest,
  downloadSchedulePdf,
};
