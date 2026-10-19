const express = require("express");
const {
  create,
  list,
  getById,
  update,
  remove,
  upsertGroup,
  removeGroup,
  duplicate,
} = require("../controllers/courseOfferingController");
const {
  validateCreateOffering,
  validateUpdateOffering,
  validateUpsertGroup,
  validateOfferingParams,
  validateGroupParams,
  validateListOfferingsQuery,
  validateDuplicateOfferings,
} = require("../validators/courseOfferingValidator");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");

const router = express.Router();


const administratorOnly = requireRole("ADMINISTRATOR");
const adminOrCoordinator = requireRole("ADMINISTRATOR", "COORDINATOR");

router.get("/", authMiddleware, adminOrCoordinator, validateListOfferingsQuery, list);
router.post(
  "/duplicate",
  authMiddleware,
  administratorOnly,
  validateDuplicateOfferings,
  duplicate
);
router.get(
  "/:offeringId",
  authMiddleware,
  adminOrCoordinator,
  validateOfferingParams,
  getById
);
router.post("/", authMiddleware, administratorOnly, validateCreateOffering, create);
router.put(
  "/:offeringId",
  authMiddleware,
  administratorOnly,
  validateOfferingParams,
  validateUpdateOffering,
  update
);
router.delete(
  "/:offeringId",
  authMiddleware,
  administratorOnly,
  validateOfferingParams,
  remove
);
router.patch(
  "/:offeringId/groups",
  authMiddleware,
  administratorOnly,
  validateOfferingParams,
  validateUpsertGroup,
  upsertGroup
);
router.delete(
  "/:offeringId/groups/:groupId",
  authMiddleware,
  administratorOnly,
  validateGroupParams,
  removeGroup
);

module.exports = router;
