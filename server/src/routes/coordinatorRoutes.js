const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  getStudents,
  getStudent,
  updateUserAccount,
} = require("../controllers/coordinatorStudentController");

const router = express.Router();

router.use(authMiddleware);

// Requirements 6-8: coordinator/admin student workflow list, search, and filters.
router.get("/students", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudents);

// Requirement 9: select a student from the searched or filtered directory.
router.get("/students/:studentId", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudent);

// Requirement 10: administrator account control preserves student history.
router.patch("/users/:userId/account-status", requireRole("ADMINISTRATOR"), updateUserAccount);

module.exports = router;
