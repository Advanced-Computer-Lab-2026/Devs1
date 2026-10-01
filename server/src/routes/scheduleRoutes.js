const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { getCurrentSchedule } = require("../controllers/scheduleController");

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

// Requirement 31: Advisor, Coordinator, or Administrator views an advising
// student's schedule by GUC student ID (XX-XXXXX)
router.get(
  "/:studentId/current",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  getCurrentSchedule
);

module.exports = router;
