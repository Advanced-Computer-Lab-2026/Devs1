const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  validateCreateCourse,
  validateUpdateCourse,
} = require("../validators/courseValidator");
const {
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
