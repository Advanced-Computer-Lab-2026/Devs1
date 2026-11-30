const express = require("express");
const auth = require("../middleware/authMiddleware");
const v = require("../validators/plannerValidator");
const service = require("../services/plannerService");
const router = express.Router();
router.use(auth, service.requirePlannerStudent);
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const handle = (fn, status = 200) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (error) {
    if (!error.statusCode && !["ValidationError"].includes(error.name) && error.code !== 11000) console.error("Planner operation failed:", error);
    const statusCode = error.statusCode || (error.code === 11000 ? 409 : error.name === "ValidationError" ? 400 : 500);
    res.status(statusCode).json({ message: error.statusCode ? error.message : error.code === 11000 ? "A category with this name already exists." : error.name === "ValidationError" ? "Check the task or category details." : "Unable to complete the Planner operation. Please try again." });
  }
};
router.get("/tasks", v.list, handle(req => service.listTasks(req.plannerOwner, req.validated.query)));
router.post("/tasks", v.empty, v.taskCreate, handle(req => service.saveTask(req.plannerOwner, null, req.body), 201));
router.patch("/tasks/:id", v.id, v.empty, v.taskUpdate, handle(req => service.saveTask(req.plannerOwner, req.params.id, req.body)));
router.delete("/tasks/:id", v.id, v.empty, v.remove, handle(req => service.removeTask(req.plannerOwner, req.params.id, req.body.revision)));
router.get("/categories", v.empty, handle(async req => ({ categories: await service.categories(req.plannerOwner) })));
router.post("/categories", v.empty, v.categoryCreate, handle(req => service.saveCategory(req.plannerOwner, null, req.body), 201));
router.patch("/categories/:id", v.id, v.empty, v.categoryUpdate, handle(req => service.saveCategory(req.plannerOwner, req.params.id, req.body)));
router.delete("/categories/:id", v.id, v.empty, v.remove, handle(req => service.removeCategory(req.plannerOwner, req.params.id, req.body.revision)));
router.get("/events", v.events, handle(req => service.calendarEvents(req.plannerOwner, req.user, req.validated.query)));
module.exports = router;
