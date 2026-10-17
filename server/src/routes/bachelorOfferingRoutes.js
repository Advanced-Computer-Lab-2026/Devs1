const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const controller = require("../controllers/bachelorProjectController");
const validators = require("../validators/bachelorProjectValidator");

const router = express.Router();

router.use(authMiddleware);

// Requirement 60: bachelor offerings, like course offerings: Administrators
// and Coordinators view them; only Administrators change them. Advisors choose
// offerings through the advising draft endpoints.
router.get(
  "/",
  requireRole("COORDINATOR", "ADMINISTRATOR"),
  validators.validateBachelorOfferingListQuery,
  controller.listBachelorOfferings
);
router.post(
  "/",
  requireRole("ADMINISTRATOR"),
  validators.validateCreateBachelorOfferingBody,
  controller.createBachelorOffering
);
router.put(
  "/:id",
  requireRole("ADMINISTRATOR"),
  validators.validateBachelorIdParams,
  validators.validateUpdateBachelorOfferingBody,
  controller.updateBachelorOffering
);
router.patch(
  "/:id/publication",
  requireRole("ADMINISTRATOR"),
  validators.validateBachelorIdParams,
  validators.validateBachelorOfferingPublicationBody,
  controller.setBachelorOfferingPublication
);
router.delete(
  "/:id",
  requireRole("ADMINISTRATOR"),
  validators.validateBachelorIdParams,
  controller.deleteBachelorOffering
);

module.exports = router;
