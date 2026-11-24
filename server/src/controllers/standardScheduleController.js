const {
  createTemplate,
  updateTemplate,
  listTemplates,
  getTemplateById,
  deleteTemplate,
} = require("../services/standardScheduleService");
const Schedule = require("../models/Schedule");

// Requirement 28: Coordinator creates a standard schedule template
const createStandardScheduleTemplate = async (req, res) => {
  try {
    const template = await createTemplate(req.user, req.body);
    res.status(201).json({
      message: "Standard schedule template created successfully.",
      template,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Create template error:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to create standard schedule template.",
    });
  }
};

// Requirement 29: Coordinator updates a standard schedule template
const updateStandardScheduleTemplate = async (req, res) => {
  try {
    const template = await updateTemplate(req.user, req.params.templateId, req.body);
    res.status(200).json({
      message: "Standard schedule template updated successfully.",
      template,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Update template error:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to update standard schedule template.",
      ...(error.assignedStudentsCount !== undefined ? { assignedStudentsCount: error.assignedStudentsCount } : {}),
    });
  }
};

// List templates
const listStandardScheduleTemplates = async (req, res) => {
  try {
    const templates = await listTemplates(req.query);
    res.status(200).json({
      count: templates.length,
      templates,
    });
  } catch (error) {
    if (!error.statusCode) console.error("List templates error:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load standard schedule templates.",
    });
  }
};

// Get template by ID
const getStandardScheduleTemplate = async (req, res) => {
  try {
    const template = await getTemplateById(req.params.templateId);
    const assignedStudentsCount = await Schedule.countDocuments({
      standardScheduleTemplate: req.params.templateId,
    });
    res.status(200).json({ template, assignedStudentsCount });
  } catch (error) {
    if (!error.statusCode) console.error("Get template error:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load standard schedule template.",
    });
  }
};

// Delete template
const deleteStandardScheduleTemplate = async (req, res) => {
  try {
    const result = await deleteTemplate(req.user, req.params.templateId);
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Delete template error:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to delete standard schedule template.",
    });
  }
};

module.exports = {
  createStandardScheduleTemplate,
  updateStandardScheduleTemplate,
  listStandardScheduleTemplates,
  getStandardScheduleTemplate,
  deleteStandardScheduleTemplate,
};
