const express = require("express");
const auth = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const controller = require("../controllers/cvDraftController");
const { validateCvDraftParams, validateCvDraftBody, validateEmptyBody } = require("../validators/cvDraftValidator");

const router = express.Router();
router.use(auth, requireRole("STUDENT"));
router.get("/me", controller.listMyCvDrafts);
router.post("/me", validateCvDraftBody, controller.createMyCvDraft);
router.get("/me/:draftId/pdf", validateCvDraftParams, controller.downloadMyCvDraftPdf);
router.get("/me/:draftId/document", validateCvDraftParams, controller.downloadMyCvDraftDocument);
router.get("/me/:draftId", validateCvDraftParams, controller.getMyCvDraft);
router.put("/me/:draftId", validateCvDraftParams, validateCvDraftBody, controller.updateMyCvDraft);
router.delete("/me/:draftId", validateCvDraftParams, validateEmptyBody, controller.deleteMyCvDraft);

module.exports = router;
