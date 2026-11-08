const express = require("express");
const auth = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateCalendarQuery, validateCalendarBody, validateCalendarCallback } = require("../validators/calendarValidator");
const controller = require("../controllers/calendarController");
const router = express.Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

// OAuth callbacks carry one-time state plus a browser-bound HttpOnly cookie, never an app JWT in the URL.
router.get("/google/callback", validateCalendarCallback, controller.callback);
router.use(auth, requireRole("STUDENT"), validateCalendarQuery);
router.get("/", controller.status);
router.post("/google/authorize", validateCalendarBody, controller.authorize);
router.post("/synchronize", validateCalendarBody, controller.synchronize);
router.delete("/", validateCalendarBody, controller.disconnect);
module.exports = router;
