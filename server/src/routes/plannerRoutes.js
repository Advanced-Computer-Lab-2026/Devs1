const express = require("express");
const auth = require("../middleware/authMiddleware");
const v = require("../validators/plannerValidator");
const service = require("../services/plannerService");
const focus = require("../services/plannerFocusService");
const fv = require("../validators/plannerFocusValidator");
const router = express.Router();
const exportsValidator = require("../validators/plannerExportValidator");
const plannerPdf = require("../services/plannerPdfService");
router.use(auth, service.requirePlannerStudent);
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const handle = (fn, status = 200) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (error) {
    if (!error.statusCode && !["ValidationError"].includes(error.name) && error.code !== 11000) console.error("Planner operation failed:", error);
    const statusCode = error.statusCode || (error.code === 11000 ? 409 : error.name === "ValidationError" ? 400 : 500);
    res.status(statusCode).json({ message: error.statusCode ? error.message : error.code === 11000 ? "A category with this name already exists." : error.name === "ValidationError" ? "Check the task or category details." : "Unable to complete the Planner operation. Please try again.", ...(error.code === "FOCUS_SESSION_ACTIVE" ? { code: error.code } : {}) });
  }
};
router.get("/tasks", v.list, handle(req => service.listTasks(req.plannerOwner, req.validated.query)));
router.get("/tasks/:id/sessions", v.id, fv.taskHistory, handle(req => focus.taskHistory(req.plannerOwner, req.params.id, req.validated.query.page)));
router.get("/focus", v.empty, handle(req => focus.state(req.plannerOwner)));
router.get("/focus/tasks", fv.tasks, handle(req => focus.todayTasks(req.plannerOwner, req.validated.query.page, req.validated.query.date)));
router.get("/focus/sessions", fv.history, handle(req => focus.history(req.plannerOwner, req.validated.query)));
router.delete("/focus/sessions/:id", v.id, v.empty, v.remove, handle(req => focus.removeHistory(req.plannerOwner, req.params.id, req.validated.body.revision)));
router.post("/focus", v.empty, fv.start, handle(req => focus.start(req.plannerOwner, req.body), 201));
router.post("/focus/:id", v.id, v.empty, fv.action, handle(req => focus.action(req.plannerOwner, req.params.id, req.body)));
router.post("/tasks", v.empty, v.taskCreate, handle(req => service.saveTask(req.plannerOwner, null, req.body), 201));
router.patch("/tasks/:id", v.id, v.empty, v.taskUpdate, handle(req => service.saveTask(req.plannerOwner, req.params.id, req.body)));
router.delete("/tasks/:id", v.id, v.empty, v.remove, handle(req => service.removeTask(req.plannerOwner, req.params.id, req.body.revision)));
router.get("/categories", v.empty, handle(async req => ({ categories: await service.categories(req.plannerOwner) })));
router.post("/categories", v.empty, v.categoryCreate, handle(req => service.saveCategory(req.plannerOwner, null, req.body), 201));
router.patch("/categories/:id", v.id, v.empty, v.categoryUpdate, handle(req => service.saveCategory(req.plannerOwner, req.params.id, req.body)));
router.delete("/categories/:id", v.id, v.empty, v.remove, handle(req => service.removeCategory(req.plannerOwner, req.params.id, req.body.revision)));
router.get("/events", v.events, handle(req => service.calendarEvents(req.plannerOwner, req.user, req.validated.query)));
for (const kind of ["plan", "focus"]) router.post(`/exports/${kind}/pdf`, v.empty, exportsValidator[kind], async (req, res) => {
  try {
    const data = await plannerPdf.exportData(req.plannerOwner, req.user, kind, req.validated.body);
    const pdf = await plannerPdf.renderPlannerPdf(data);
    res.type("application/pdf").set("Content-Disposition", `attachment; filename="${kind}-${data.start.toISODate()}.pdf"`).send(pdf);
  } catch (error) {
    console.error("Planner PDF failed:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to prepare the PDF. Please try again." });
  }
});
module.exports = router;
