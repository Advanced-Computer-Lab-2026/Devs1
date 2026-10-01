const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  getStudents,
  getStudent,
  lookupAdvisor,
  updateUserAccountStatus,
  changeAdvisorMembership,
} = require("../controllers/coordinatorStudentController");

const router = express.Router();

router.use(authMiddleware);

// Requirements 6-9: coordinator/admin student search, filters, and detail selection.
router.get("/students", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudents);
router.get("/students/:studentId", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudent);

// Requirement 10: administrator account control.
router.patch("/users/:userId/account-status", requireRole("ADMINISTRATOR"), updateUserAccountStatus);

// Requirements 11-12: coordinator advisor membership management.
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
