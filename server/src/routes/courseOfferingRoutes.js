const express = require("express");
const {
  create,
  list,
  getById,
  update,
  remove,
  upsertGroup,
  removeGroup,
} = require("../controllers/courseOfferingController");
const {
  validateCreateOffering,
  validateUpdateOffering,
  validateUpsertGroup,
  validateOfferingParams,
  validateGroupParams,
  validateListOfferingsQuery,
} = require("../validators/courseOfferingValidator");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");

const router = express.Router();


const administratorOnly = requireRole("ADMINISTRATOR");

router.get("/", authMiddleware, administratorOnly, validateListOfferingsQuery, list);
router.get(
  "/:offeringId",
  authMiddleware,
  administratorOnly,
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
