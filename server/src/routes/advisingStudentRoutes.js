const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  getAdvisingStudents,
  getStudentAcademicHistory,
  downloadTranscriptPdf,
  getMyWallet,
  getStudentSchedulingPreferences,
  updateStudentSchedulingPreferences,
  requireActiveAdvisor,
} = require("../controllers/advisingStudentController");

const router = express.Router();

router.use(authMiddleware);

// Requirement 50: every Advisor sees every advising student, including those
// assigned to other Advisors. Coordinators use the same list to reach a
// student's academic history (requirement 54).
router.get(
  "/",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  getAdvisingStudents
);

// Requirements 54 and 56 for the signed-in advising student. Registered before
// "/:studentId" so "me" is never read as a student ID.
router.get("/me/academic-history", requireRole("STUDENT"), getStudentAcademicHistory);
router.get("/me/academic-history/pdf", requireRole("STUDENT"), downloadTranscriptPdf);

// Requirement 89: signed-in advising student views their wallet balance and transaction history.
router.get("/me/wallet", requireRole("STUDENT"), getMyWallet);

// Requirement 57: signed-in advising student views/submits their scheduling preferences.
router.get(
  "/me/scheduling-preferences",
  requireRole("STUDENT"),
  getStudentSchedulingPreferences
);
router.post(
  "/me/scheduling-preferences",
  requireRole("STUDENT"),
  updateStudentSchedulingPreferences
);
router.put(
  "/me/scheduling-preferences",
  requireRole("STUDENT"),
  updateStudentSchedulingPreferences
);

// Requirements 54 and 56 for Advisors and Coordinators, by GUC student ID.
router.get(
  "/:studentId/academic-history",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  getStudentAcademicHistory
);
router.get(
  "/:studentId/academic-history/pdf",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  downloadTranscriptPdf
);

// Requirement 57: Advisors and Coordinators view/update student scheduling preferences.
router.get(
  "/:studentId/scheduling-preferences",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  getStudentSchedulingPreferences
);
router.post(
  "/:studentId/scheduling-preferences",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  updateStudentSchedulingPreferences
);
router.put(
  "/:studentId/scheduling-preferences",
  requireRole("ADVISOR", "COORDINATOR"),
  requireActiveAdvisor,
  updateStudentSchedulingPreferences
);

module.exports = router;
