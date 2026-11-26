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
  lookupUser,
  getStudents,
  getStudent,
  updateUserAccount,
  lookupAdvisor,
  assignAdvisorToStudent,
  assignStandardScheduleToStudent,
  changeAdvisorMembership,
  assignNormalBachelorProject,
  removeNormalBachelorProject,
} = require("../controllers/coordinatorStudentController");
const {
  validateUserLookupQuery,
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
  validateExitExamRequestParams,
  validateExitExamDecisionBody,
  validatePendingWorkQuery,
  validateScheduleHistoryQuery,
} = require("../validators/coordinatorValidator");
const { getDashboard } = require("../controllers/pendingWorkDashboardController");
const { getScheduleHistory, getStudentHistory } = require("../controllers/scheduleActivityController");
const {
  listCoordinatorPlans,
  getCoordinatorPlan,
  decideCoordinatorPlan,
} = require("../controllers/graduationPlanController");
const { decideExitExamRequest } = require("../controllers/coordinatorExitExamController");
const {
  validateCoordinatorGraduationPlansQuery,
  validateGraduationPlanIdParams,
  validateCoordinatorGraduationDecisionBody,
} = require("../validators/graduationPlanValidator");

const router = express.Router();
const { validateNormalBachelorAssignmentBody, validateNormalBachelorRemovalBody } = require("../validators/bachelorProjectValidator");

router.use(authMiddleware);
router.get("/users/lookup", requireRole("ADMINISTRATOR"), validateUserLookupQuery, lookupUser);

router.post("/students/:studentId/bachelor-project", requireRole("COORDINATOR"),
  validateStudentParams, validateNormalBachelorAssignmentBody, assignNormalBachelorProject);
router.delete("/students/:studentId/bachelor-project", requireRole("COORDINATOR"),
  validateStudentParams, validateNormalBachelorRemovalBody, removeNormalBachelorProject);

// Coordinators decide an exit-exam request from its submitted graduation plan.
router.patch(
  "/exit-exam-requests/:requestId/decision",
  requireRole("COORDINATOR"),
  validateExitExamRequestParams,
  validateExitExamDecisionBody,
  decideExitExamRequest
);

// Requirements 110-113: submitted graduation plans, filtering, search and decisions.
router.get(
  "/graduation-plans",
  requireRole("COORDINATOR"),
  validateCoordinatorGraduationPlansQuery,
  listCoordinatorPlans
);
router.get(
  "/graduation-plans/:planId",
  requireRole("COORDINATOR"),
  validateGraduationPlanIdParams,
  getCoordinatorPlan
);
router.patch(
  "/graduation-plans/:planId/decision",
  requireRole("COORDINATOR"),
  validateGraduationPlanIdParams,
  validateCoordinatorGraduationDecisionBody,
  decideCoordinatorPlan
);

// Requirements 85-86: Coordinators search/filter requests created under Requirement 83.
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

// Requirement 122: Coordinator-only, read-only pending-work dashboard.
router.get(
  "/pending-work",
  requireRole("COORDINATOR"),
  validatePendingWorkQuery,
  getDashboard
);

// Requirement 123: read-only history of schedule processing and reopening,
// for all advising students or the selected one. Entries are only ever
// written by the process and reopen actions themselves.
router.get(
  "/schedule-history",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validateScheduleHistoryQuery,
  getScheduleHistory
);
router.get(
  "/students/:studentId/schedule-history",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validateStudentParams,
  validateScheduleHistoryQuery,
  getStudentHistory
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
