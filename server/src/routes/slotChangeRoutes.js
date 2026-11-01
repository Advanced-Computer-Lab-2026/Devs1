const express = require("express");
const { list, listMy, withdraw, compare, create } = require("../controllers/slotChangeController");
const {
  validateListSlotChangesQuery,
  validateSlotChangeRequestIdParams,
  validateCreateSlotChangeBody,
} = require("../validators/slotChangeValidator");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");

const router = express.Router();

const staffOnly = requireRole("ADVISOR", "COORDINATOR", "ADMINISTRATOR");

router.get("/", authMiddleware, staffOnly, validateListSlotChangesQuery, list);
router.post(
  "/",
  authMiddleware,
  requireRole("STUDENT"),
  validateCreateSlotChangeBody,
  create
);
router.get("/me", authMiddleware, requireRole("STUDENT"), listMy);
router.get(
  "/:requestId/comparison",
  authMiddleware,
  requireRole("ADVISOR", "COORDINATOR"),
  validateSlotChangeRequestIdParams,
  compare
);
router.post(
  "/:requestId/withdraw",
  authMiddleware,
  requireRole("STUDENT"),
  validateSlotChangeRequestIdParams,
  withdraw
);
router.patch(
  "/:requestId/withdraw",
  authMiddleware,
  requireRole("STUDENT"),
  validateSlotChangeRequestIdParams,
  withdraw
);
router.delete(
  "/:requestId",
  authMiddleware,
  requireRole("STUDENT"),
  validateSlotChangeRequestIdParams,
  withdraw
);
router.delete(
  "/me/:requestId",
  authMiddleware,
  requireRole("STUDENT"),
  validateSlotChangeRequestIdParams,
  withdraw
);

module.exports = router;

