const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  validateCreateCourse,
  validateUpdateCourse,
  validateImportCourses,
} = require("../validators/courseValidator");
const {
  importCourses,
  createCourse,
  getCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
} = require("../controllers/courseController");

const router = express.Router();

router.use(authMiddleware);

// Catalogue viewing (students, advisors, admins)
router.get("/", getCourses);
router.get("/:id", getCourseById);

// Requirement 128: bulk import from a CSV file. Registered as a literal path
// so it is never captured by the "/:id" route above. Add ?dryRun=true to
// validate a file and see what it would change without writing anything.
router.post(
  "/import",
  requireRole("ADMINISTRATOR"),
  validateImportCourses,
  importCourses
);

// Administrator CRUD operations
router.post(
  "/",
  requireRole("ADMINISTRATOR"),
  validateCreateCourse,
  createCourse
);

router.put(
  "/:id",
  requireRole("ADMINISTRATOR"),
  validateUpdateCourse,
  updateCourse
);

router.delete(
  "/:id",
  requireRole("ADMINISTRATOR"),
  deleteCourse
);

module.exports = router;
