const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  validateScheduleActivityQuery,
} = require("../validators/scheduleActivityValidator");
const {
  list,
  exportCsv,
} = require("../controllers/scheduleActivityController");

const router = express.Router();

const staffOnly = requireRole("COORDINATOR", "ADMINISTRATOR");

// Requirement 126: Export the displayed schedule activity history as CSV
router.get("/export", authMiddleware, staffOnly, validateScheduleActivityQuery, exportCsv);

// Requirements 123-125: View, filter, and search schedule activity history
router.get("/", authMiddleware, staffOnly, validateScheduleActivityQuery, list);

module.exports = router;

