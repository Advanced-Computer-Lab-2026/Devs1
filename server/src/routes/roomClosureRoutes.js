const router = require("express").Router();
const auth = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const v = require("../validators/roomClosureValidator");
const c = require("../controllers/roomClosureController");

router.use(auth);
router.use(requireRole("COORDINATOR", "ADMINISTRATOR"));

router.get("/rooms", c.listRoomsForClosure);
router.get("/", v.validateListClosures, c.list);
router.post("/", v.validateCreateClosure, c.create);
router.post("/:id/cancel", v.validateClosureParams, v.validateCancelClosure, c.cancel);

module.exports = router;
