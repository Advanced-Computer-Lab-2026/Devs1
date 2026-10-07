const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  createStandardScheduleTemplate,
  updateStandardScheduleTemplate,
  listStandardScheduleTemplates,
  getStandardScheduleTemplate,
  deleteStandardScheduleTemplate,
} = require("../controllers/standardScheduleController");

const router = express.Router();

router.use(authMiddleware);

// Coordinators and Administrators can read templates
router.get("/", requireRole("COORDINATOR", "ADMINISTRATOR"), listStandardScheduleTemplates);
router.get("/:templateId", requireRole("COORDINATOR", "ADMINISTRATOR"), getStandardScheduleTemplate);

// Requirement 28: Coordinator creates a standard schedule template
router.post("/", requireRole("COORDINATOR"), createStandardScheduleTemplate);

// Requirement 29: Coordinator updates a standard schedule template
router.put("/:templateId", requireRole("COORDINATOR"), updateStandardScheduleTemplate);

// Coordinator deletes an unused standard schedule template
router.delete("/:templateId", requireRole("COORDINATOR"), deleteStandardScheduleTemplate);

module.exports = router;

