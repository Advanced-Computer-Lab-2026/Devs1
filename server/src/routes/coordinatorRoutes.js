const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  decideRemovalRequest,
  listRemovalRequests,
  getRemovalRequest,
} = require("../controllers/mandatoryCourseRemovalController");
const {
  listExtraHoursRequests,
  decideExtraHoursRequest,
} = require("../controllers/coordinatorExtraHoursController");
const {
  getStudents,
  getStudent,
  updateUserAccount,
  lookupAdvisor,
  assignAdvisorToStudent,
  assignStandardScheduleToStudent,
  changeAdvisorMembership,
} = require("../controllers/coordinatorStudentController");
const {
  validateStudentListQuery,
  validateStudentParams,
  validateUserParams,
  validateAdvisorLookupQuery,
  validateAdvisorEmailBody,
  validateAccountStatusBody,
  validateTemplateAssignmentBody,
  validateRemovalRequestParams,
  validateRemovalDecisionBody,
  validateRemovalRequestListQuery,
  validateExtraHoursRequestListQuery,
  validateExtraHoursRequestParams,
  validateExtraHoursDecisionBody,
} = require("../validators/coordinatorValidator");

const router = express.Router();

router.use(authMiddleware);

// Requirement 86: Coordinators filter extra-hours requests created under Requirement 83.
router.get(
  "/extra-hours-requests",
  requireRole("COORDINATOR"),
  validateExtraHoursRequestListQuery,
  listExtraHoursRequests
);

// Requirement 87: Coordinators decide a pending extra-hours request.
router.patch(
  "/extra-hours-requests/:requestId/decision",
  requireRole("COORDINATOR"),
  validateExtraHoursRequestParams,
  validateExtraHoursDecisionBody,
  decideExtraHoursRequest
);

// Requirements 65-67: Coordinators list, search and filter removal requests.
router.get(
  "/mandatory-course-removal-requests",
  requireRole("COORDINATOR"),
  validateRemovalRequestListQuery,
  listRemovalRequests
);

// Requirement 68: open one request selected from the list.
router.get(
  "/mandatory-course-removal-requests/:requestId",
  requireRole("COORDINATOR"),
  validateRemovalRequestParams,
  getRemovalRequest
);

// Requirement 69: Coordinators decide existing mandatory-course removals.
router.patch(
  "/mandatory-course-removal-requests/:requestId/decision",
  requireRole("COORDINATOR"),
  validateRemovalRequestParams,
  validateRemovalDecisionBody,
  decideRemovalRequest
);

// Requirements 6-8: coordinator/admin student workflow list, search, and filters.
router.get(
  "/students",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validateStudentListQuery,
  getStudents
);

// Requirement 9: select a student from the searched or filtered directory.
router.get(
  "/students/:studentId",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validateStudentParams,
  getStudent
);

// Requirement 14: coordinators assign or reassign an Advisor to an advising student.
router.put(
  "/students/:studentId/advisor-assignment",
  requireRole("COORDINATOR"),
  validateStudentParams,
  validateAdvisorEmailBody,
  assignAdvisorToStudent
);

// Requirement 30: coordinators assign or reassign a standard schedule template to a normal student.
router.put(
  "/students/:studentId/standard-schedule",
  requireRole("COORDINATOR"),
  validateStudentParams,
  validateTemplateAssignmentBody,
  assignStandardScheduleToStudent
);

// Requirement 10: administrator account control preserves student history.
router.patch(
  "/users/:userId/account-status",
  requireRole("ADMINISTRATOR"),
  validateUserParams,
  validateAccountStatusBody,
  updateUserAccount
);

// Requirements 11-12: only coordinators manage advisor membership.
router.get(
  "/advisors/lookup",
  requireRole("COORDINATOR"),
  validateAdvisorLookupQuery,
  lookupAdvisor
);
router.post("/advisors", requireRole("COORDINATOR"), validateAdvisorEmailBody, (req, res, next) => {
  req.params.action = "add";
  next();
}, changeAdvisorMembership);
router.delete("/advisors", requireRole("COORDINATOR"), validateAdvisorEmailBody, (req, res, next) => {
  req.params.action = "remove";
  next();
}, changeAdvisorMembership);

module.exports = router;
