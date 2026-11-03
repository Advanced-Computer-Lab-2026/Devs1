const express = require("express");
const { list, listMy, withdraw, compare, create, decide, details } = require("../controllers/slotChangeController");
const {
  validateListSlotChangesQuery,
  validateSlotChangeRequestIdParams,
  validateCreateSlotChangeBody,
  validateDecideSlotChangeBody,
  validateSlotChangeCreateBody,
  validateSlotChangeDecideBody,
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
router.post("/", authMiddleware, requireRole("STUDENT"), validateSlotChangeCreateBody, create);
router.get(
  "/:requestId/comparison",
  authMiddleware,
  requireRole("ADVISOR", "COORDINATOR"),
  validateSlotChangeRequestIdParams,
  compare
);
// Requirement 46: registered after "/me" so that path is not read as an id.
router.get(
  "/:requestId",
  authMiddleware,
  requireRole("ADVISOR", "COORDINATOR"),
  validateSlotChangeRequestIdParams,
  details
);
router.patch(
  "/:requestId/decide",
  authMiddleware,
  requireRole("ADVISOR", "COORDINATOR"),
  validateSlotChangeRequestIdParams,
  validateSlotChangeDecideBody,
  decide
);
router.patch(
  "/:requestId/decision",
  authMiddleware,
  requireRole("ADVISOR", "COORDINATOR"),
  validateSlotChangeRequestIdParams,
  validateDecideSlotChangeBody,
  decide
);
router.post(
  "/:requestId/decision",
  authMiddleware,
  requireRole("ADVISOR", "COORDINATOR"),
  validateSlotChangeRequestIdParams,
  validateDecideSlotChangeBody,
  decide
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

