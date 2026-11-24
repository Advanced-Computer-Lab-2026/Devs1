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
const {
  validateTemplateBody,
  validateTemplateUpdateBody,
  validateTemplateListQuery,
  validateTemplateParams,
} = require("../validators/standardScheduleApiValidator");

const router = express.Router();

router.use(authMiddleware);

// Coordinators and Administrators can read templates
router.get(
  "/",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validateTemplateListQuery,
  listStandardScheduleTemplates
);
router.get(
  "/:templateId",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validateTemplateParams,
  getStandardScheduleTemplate
);

// Requirement 28: Coordinator creates a standard schedule template
router.post(
  "/",
  requireRole("COORDINATOR"),
  validateTemplateBody,
  createStandardScheduleTemplate
);

// Requirement 29: Coordinator updates a standard schedule template
router.put(
  "/:templateId",
  requireRole("COORDINATOR"),
  validateTemplateParams,
  validateTemplateUpdateBody,
  updateStandardScheduleTemplate
);

// Coordinator deletes an unused standard schedule template
router.delete(
  "/:templateId",
  requireRole("COORDINATOR"),
  validateTemplateParams,
  deleteStandardScheduleTemplate
);

module.exports = router;

