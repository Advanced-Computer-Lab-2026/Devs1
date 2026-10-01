const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { getStudents } = require("../controllers/coordinatorStudentController");

const router = express.Router();

router.use(authMiddleware);

// Requirements 6-8: coordinator/admin student workflow list, search, and filters.
router.get("/students", requireRole("COORDINATOR", "ADMINISTRATOR"), getStudents);

module.exports = router;
