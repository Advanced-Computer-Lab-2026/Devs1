const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  validateCreateAcademicTerm,
  validateUpdateAcademicTerm,
} = require("../validators/academicTermValidator");
const {
  createTerm,
  getTerms,
  getTermById,
  getActiveTerm,
  updateTerm,
  deleteTerm,
} = require("../controllers/academicTermController");

const router = express.Router();

router.use(authMiddleware);

// Publicly readable for authenticated users (students, advisors, admins)
router.get("/active", getActiveTerm);
router.get("/", getTerms);
router.get("/:id", getTermById);

// Administrator only
router.post(
  "/",
  requireRole("ADMINISTRATOR"),
  validateCreateAcademicTerm,
  createTerm
);

router.put(
  "/:id",
  requireRole("ADMINISTRATOR"),
  validateUpdateAcademicTerm,
  updateTerm
);

router.delete(
  "/:id",
  requireRole("ADMINISTRATOR"),
  deleteTerm
);

module.exports = router;
