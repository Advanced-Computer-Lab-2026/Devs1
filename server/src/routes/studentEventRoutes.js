const express = require("express");
const auth = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const {
  validateEventParams,
  validateListEventsQuery,
  validateCreateEventBody,
  validateUpdateEventBody,
} = require("../validators/studentEventValidator");
const controller = require("../controllers/studentEventController");

const router = express.Router();

router.use(auth, requireRole("STUDENT"));

router.get("/", validateListEventsQuery, controller.listEvents);
router.post("/", validateCreateEventBody, controller.createEvent);
router.patch("/:eventId", validateEventParams, validateUpdateEventBody, controller.updateEvent);
router.delete("/:eventId", validateEventParams, controller.deleteEvent);
router.post("/:eventId/sync", validateEventParams, controller.syncEvent);

module.exports = router;
