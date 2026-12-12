const CvDraft = require("../models/CvDraft");
const Student = require("../models/Student");
const { renderCvDraftPdf } = require("../services/cvDraftPdfService");
const { renderCvDraftDocument } = require("../services/cvDraftDocumentService");

const studentForUser = async (userId) => {
  const student = await Student.findOne({ user: userId }).select("_id").lean();
  if (!student) {
    const error = new Error("Student profile was not found.");
    error.statusCode = 404;
    throw error;
  }
  return student;
};

const handle = (action, fallback) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    if (!error.statusCode) console.error(fallback, error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : fallback });
  }
};

const listMyCvDrafts = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const drafts = await CvDraft.find({ student: student._id }).select("title contact.fullName updatedAt createdAt").sort({ updatedAt: -1 }).lean();
  res.status(200).json({ drafts });
}, "Unable to load your CV drafts.");

const createMyCvDraft = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const draft = await CvDraft.create({ ...req.body, student: student._id });
  res.status(201).json({ draft });
}, "Unable to create your CV draft.");

const updateMyCvDraft = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const draft = await CvDraft.findOneAndUpdate(
    { _id: req.params.draftId, student: student._id },
    { $set: req.body },
    { new: true, runValidators: true }
  );
  if (!draft) return res.status(404).json({ message: "CV draft was not found." });
  res.status(200).json({ draft });
}, "Unable to save your CV draft.");

const getMyCvDraft = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const draft = await CvDraft.findOne({ _id: req.params.draftId, student: student._id }).lean();
  if (!draft) return res.status(404).json({ message: "CV draft was not found." });
  res.status(200).json({ draft });
}, "Unable to load this CV draft.");

const deleteMyCvDraft = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const draft = await CvDraft.findOneAndDelete({ _id: req.params.draftId, student: student._id });
  if (!draft) return res.status(404).json({ message: "CV draft was not found." });
  res.status(200).json({ message: "CV draft deleted." });
}, "Unable to delete this CV draft.");

const downloadMyCvDraftPdf = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const draft = await CvDraft.findOne({ _id: req.params.draftId, student: student._id }).lean();
  if (!draft) return res.status(404).json({ message: "CV draft was not found." });
  const pdf = await renderCvDraftPdf(draft);
  const safeTitle = (draft.title || "student-cv").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "student-cv";
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}.pdf"`);
  res.setHeader("Content-Length", pdf.length);
  res.status(200).send(pdf);
}, "Unable to generate the CV PDF.");

const downloadMyCvDraftDocument = handle(async (req, res) => {
  const student = await studentForUser(req.user.id);
  const draft = await CvDraft.findOne({ _id: req.params.draftId, student: student._id }).lean();
  if (!draft) return res.status(404).json({ message: "CV draft was not found." });
  const document = renderCvDraftDocument(draft);
  const safeTitle = (draft.title || "student-cv").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "student-cv";
  res.setHeader("Content-Type", "application/rtf; charset=us-ascii");
  res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}.rtf"`);
  res.setHeader("Content-Length", document.length);
  res.status(200).send(document);
}, "Unable to generate the CV document.");

module.exports = { listMyCvDrafts, createMyCvDraft, getMyCvDraft, updateMyCvDraft, deleteMyCvDraft, downloadMyCvDraftPdf, downloadMyCvDraftDocument };
