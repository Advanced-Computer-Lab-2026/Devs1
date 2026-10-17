const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { requireActiveAdvisor } = require("../controllers/advisingStudentController");
const controller = require("../controllers/bachelorProjectController");
const validators = require("../validators/bachelorProjectValidator");

const router = express.Router();

router.use(authMiddleware);

// Requirement 60: the bachelor catalogue. Advising staff can browse it;
// only Administrators create, edit or delete projects.
router.get(
  "/",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  requireActiveAdvisor,
  validators.validateBachelorProjectListQuery,
  controller.listBachelorProjects
);
router.get(
  "/:id",
  requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR"),
  requireActiveAdvisor,
  validators.validateBachelorIdParams,
  controller.getBachelorProject
);
router.post("/", requireRole("ADMINISTRATOR"), validators.validateBachelorProjectBody, controller.createBachelorProject);
router.put(
  "/:id",
  requireRole("ADMINISTRATOR"),
  validators.validateBachelorIdParams,
  validators.validateBachelorProjectBody,
  controller.updateBachelorProject
);
router.delete("/:id", requireRole("ADMINISTRATOR"), validators.validateBachelorIdParams, controller.deleteBachelorProject);

module.exports = router;
