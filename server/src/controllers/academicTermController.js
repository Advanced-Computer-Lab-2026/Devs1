const academicTermService = require("../services/academicTermService");
const { getDeadlineStatus } = require("../services/deadlineService");

const createTerm = async (req, res) => {
  try {
    const term = await academicTermService.createAcademicTerm(req.body);
    const deadlineStatus = getDeadlineStatus(term);

    res.status(201).json({
      message: "Academic term created successfully.",
      term,
      deadlineStatus,
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      message: error.message,
    });
  }
};

const getTerms = async (req, res) => {
  try {
    const terms = await academicTermService.getAllAcademicTerms();
    const enrichedTerms = terms.map((term) => ({
      ...term.toObject(),
      deadlineStatus: getDeadlineStatus(term),
    }));

    res.status(200).json({
      terms: enrichedTerms,
    });
  } catch (error) {
    res.status(500).json({
      message: error.message || "Failed to retrieve academic terms.",
    });
  }
};

const getTermById = async (req, res) => {
  try {
    const term = await academicTermService.getAcademicTermById(req.params.id);
    const deadlineStatus = getDeadlineStatus(term);

    res.status(200).json({
      term,
      deadlineStatus,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
    });
  }
};

const getActiveTerm = async (req, res) => {
  try {
    const term = await academicTermService.getCurrentActiveAcademicTerm();
    if (!term) {
      return res.status(404).json({
        message: "No active or upcoming academic term found.",
      });
    }

    const deadlineStatus = getDeadlineStatus(term);

    res.status(200).json({
      term,
      deadlineStatus,
    });
  } catch (error) {
    res.status(500).json({
      message: error.message || "Failed to retrieve active academic term.",
    });
  }
};

const updateTerm = async (req, res) => {
  try {
    const term = await academicTermService.updateAcademicTerm(
      req.params.id,
      req.body
    );
    const deadlineStatus = getDeadlineStatus(term);

    res.status(200).json({
      message: "Academic term updated successfully.",
      term,
      deadlineStatus,
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      message: error.message,
    });
  }
};

const deleteTerm = async (req, res) => {
  try {
    await academicTermService.deleteAcademicTerm(req.params.id);
    res.status(200).json({
      message: "Academic term deleted successfully.",
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({
      message: error.message,
    });
  }
};

module.exports = {
  createTerm,
  getTerms,
  getTermById,
  getActiveTerm,
  updateTerm,
  deleteTerm,
};
