const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  getCurrentSchedule,
  getRegisteredCourses,
  getCourseDetails,
  getEligibleSwapGroupsList,
  downloadSchedulePdf,
} = require("../controllers/scheduleController");
const {
  validateScheduleStudentParams,
  validateScheduleCourseParams,
  validateScheduleStudentCourseParams,
} = require("../validators/scheduleValidator");

const router = express.Router();

router.use(authMiddleware);

// Requirement 31: Signed-in student views their own current schedule
// A Normal Student sees only their own PROCESSED schedule
// An Advising Student sees their own READY_FOR_STUDENT_REVIEW or PROCESSED schedule
router.get(
  "/me/current",
  requireRole("STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  getCurrentSchedule
);

// Requirement 49: Signed-in student downloads their own processed schedule as a PDF
router.get("/me/current/pdf", requireRole("STUDENT"), downloadSchedulePdf);

// Requirement 32: Signed-in student views their registered courses and credit hours
router.get(
  "/me/registered-courses",
  requireRole("STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  getRegisteredCourses
);

// Requirement 31: Advisor, Coordinator, or Administrator views an advising
// student's schedule by GUC student ID (XX-XXXXX)
router.get(
  "/:studentId/current",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  validateScheduleStudentParams,
  getCurrentSchedule
);

// Requirement 32: Advisor, Coordinator, or Administrator views a
// student's registered courses and credit hours
router.get(
  "/:studentId/registered-courses",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  validateScheduleStudentParams,
  getRegisteredCourses
);

// Requirement 33: Student views lecture, tutorial, and lab details for a registered course
router.get(
  "/me/courses/:courseId",
  requireRole("STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  validateScheduleCourseParams,
  getCourseDetails
);

// Requirement 33: Advisor, Coordinator, or Administrator views a student's course details
router.get(
  "/:studentId/courses/:courseId",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  validateScheduleStudentCourseParams,
  getCourseDetails
);

// Requirement 34: Normal student views eligible destination groups for whole-schedule swap
router.get(
  "/me/swap-groups",
  requireRole("STUDENT"),
  getEligibleSwapGroupsList
);

module.exports = router;
