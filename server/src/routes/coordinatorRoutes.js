const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  getStudents,
  getStudent,
  updateUserAccount,
  lookupAdvisor,
  assignAdvisorToStudent,
  assignStandardScheduleToStudent,
  changeAdvisorMembership,
} = require("../controllers/coordinatorStudentController");

const router = express.Router();

router.use(authMiddleware);

// Requirements 6-8: coordinator/admin student workflow list, search, and filters.
router.get("/students", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudents);

// Requirement 9: select a student from the searched or filtered directory.
router.get("/students/:studentId", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudent);

// Requirement 14: coordinators assign or reassign an Advisor to an advising student.
router.put(
  "/students/:studentId/advisor-assignment",
  requireRole("COORDINATOR"),
  assignAdvisorToStudent
);

// Requirement 30: coordinators assign or reassign a standard schedule template to a normal student.
router.put(
  "/students/:studentId/standard-schedule",
  requireRole("COORDINATOR"),
  assignStandardScheduleToStudent
);

// Requirement 10: administrator account control preserves student history.
router.patch("/users/:userId/account-status", requireRole("ADMINISTRATOR"), updateUserAccount);

// Requirements 11-12: only coordinators manage advisor membership.
router.get("/advisors/lookup", requireRole("COORDINATOR"), lookupAdvisor);
router.post("/advisors", requireRole("COORDINATOR"), (req, res, next) => {
  req.params.action = "add";
  next();
}, changeAdvisorMembership);
router.delete("/advisors", requireRole("COORDINATOR"), (req, res, next) => {
  req.params.action = "remove";
  next();
}, changeAdvisorMembership);

module.exports = router;
