const router = require("express").Router();
const auth = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const v = require("../validators/roomReservationValidator");
const c = require("../controllers/roomReservationController");

router.use(auth);

router.post("/", v.validateCreateReservation, c.create);
router.get("/my", v.validateMyReservations, c.listMine);
router.get("/", requireRole("COORDINATOR", "ADMINISTRATOR"), v.validateStaffReservations, c.listAll);
router.post("/:id/approve", requireRole("COORDINATOR", "ADMINISTRATOR"), v.validateReservationParams, v.validateApproveReservation, c.approve);
router.post("/:id/reject", requireRole("COORDINATOR", "ADMINISTRATOR"), v.validateReservationParams, v.validateRejectReservation, c.reject);
router.post("/:id/cancel", v.validateReservationParams, v.validateCancelReservation, c.cancel);

module.exports = router;
