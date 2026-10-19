const express = require("express");
const { list } = require("../controllers/slotChangeController");
const {
  validateListSlotChangesQuery,
} = require("../validators/slotChangeValidator");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");

const router = express.Router();

const staffOnly = requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR");

router.get("/", authMiddleware, staffOnly, validateListSlotChangesQuery, list);

module.exports = router;

