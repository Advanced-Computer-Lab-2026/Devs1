const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  validateCreateAcademicTerm,
  validateUpdateAcademicTerm,
  validateAcademicTermParams,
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
router.get("/:id", validateAcademicTermParams, getTermById);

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
  validateAcademicTermParams,
  validateUpdateAcademicTerm,
  updateTerm
);

router.delete(
  "/:id",
  requireRole("ADMINISTRATOR"),
  validateAcademicTermParams,
  deleteTerm
);

module.exports = router;
