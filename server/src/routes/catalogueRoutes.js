const express = require("express");
const { listCourses, listTerms } = require("../controllers/catalogueController");
const {
  validateListCoursesQuery,
  validateListTermsQuery,
} = require("../validators/catalogueValidator");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();


router.get("/courses", authMiddleware, validateListCoursesQuery, listCourses);
router.get("/terms", authMiddleware, validateListTermsQuery, listTerms);

module.exports = router;
